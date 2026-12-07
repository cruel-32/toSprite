import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { SpriteService } from './service'

const id = z.string().uuid()
const ids = z.array(id).min(1).max(256)
const int = (min: number, max: number) => z.number().int().min(min).max(max)
const crop = z.object({ x: int(0, 16384), y: int(0, 16384), width: int(1, 16384), height: int(1, 16384) })
const chromaKey = z.object({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/), similarity: z.number().min(0.00001).max(1), blend: z.number().min(0).max(1) })

export function createServer(service: SpriteService, remote?: { uploadUrl: string; present: (value: unknown) => unknown }) {
  const server = new McpServer({ name: 'tosprite', version: '1.0.0' }, {
    instructions: (remote
      ? `Remote Docker service. Upload files up to 8 MB with upload_asset (base64), or POST raw file bytes up to 100 MB to ${remote.uploadUrl} with Authorization: Bearer <your key>, Mcp-Session-Id from initialize, and X-Filename. Never pass client filesystem paths to this server. Asset downloads are signed URLs expiring in 15 minutes; call inspect_asset again to renew. Sessions expire after inactivity and do not survive server restarts.`
      : 'Import a local file with inspect_asset. No web server is required.') + ' Processing tools return jobId; poll get_job about once per second until succeeded or failed. Use returned asset IDs for further operations. Inspect preview_asset before final export.',
  })
  const annotations = { destructiveHint: false, openWorldHint: false, readOnlyHint: false, idempotentHint: false }
  async function result(work: () => unknown | Promise<unknown>) {
    try {
      const value = await work()
      const structuredContent = { result: remote ? remote.present(value) : value }
      return { content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent }
    } catch (error) {
      let message = error instanceof Error ? error.message : String(error)
      if (remote) message = message.replaceAll(service.outputRoot, '[output]').replaceAll(service.inputRoot, '[input]')
      return { isError: true, content: [{ type: 'text' as const, text: message }] }
    }
  }
  if (remote) {
    server.registerTool('upload_asset', {
      description: 'Upload image/video bytes as base64, up to 8 MB decoded. For larger files, use the authenticated raw-byte HTTP upload endpoint from server instructions. Returns an asset ID; never supply server paths or remote URLs.',
      inputSchema: { filename: z.string().min(1).max(255), base64: z.string().min(4).max(11_184_812) }, annotations,
    }, ({ filename, base64 }) => result(async () => {
      if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error('Invalid base64 encoding.')
      const data = Buffer.from(base64, 'base64')
      if (data.length > 8 * 1024 * 1024) throw new Error('Use the HTTP upload endpoint for files larger than 8 MB.')
      return service.upload(filename, data)
    }))
    server.registerTool('inspect_asset', {
      description: 'Inspect an asset uploaded in this MCP session and renew its signed download URL. Does not read server or client filesystem paths.',
      inputSchema: { assetId: id }, annotations: { ...annotations, readOnlyHint: true },
    }, ({ assetId }) => result(() => service.asset(assetId)))
  } else server.registerTool('inspect_asset', {
    description: 'Import and inspect a local image/video (max 100 MB) inside TOSPRITE_INPUT_ROOT. Returns asset ID, dimensions, duration or actual transparency. Makes a private working copy; never edits the original.',
    inputSchema: { path: z.string().min(1).describe('Absolute path or path relative to TOSPRITE_INPUT_ROOT.') }, annotations,
  }, ({ path }) => result(() => service.inspect(path)))
  server.registerTool('extract_frames', {
    description: 'Queue PNG frame extraction from a video or animated GIF (GIF uploads have kind video). Times are seconds; FPS is sampling rate. GIF looping is ignored; source transparency is preserved. Use a short preview range first. Returns jobId; get_job yields ordered image assets.',
    inputSchema: { assetId: id, startTime: z.number().min(0), endTime: z.number().positive(), fps: z.number().min(0.1).max(60).default(12), maxFrames: int(1, 256).default(48), crop: crop.optional() }, annotations,
  }, ({ assetId, crop, ...settings }) => result(() => {
    service.asset(assetId, 'video')
    return service.submit(() => service.extract(assetId, settings, crop))
  }))
  server.registerTool('remove_background', {
    description: 'Queue background removal on images, preserving originals. chromakey uses FFmpeg; ai uses bundled local IMG.LY model resources. Preview results: AI can erase desired content in complex UI sheets. Returns jobId, then new image assets via get_job.',
    inputSchema: { assetIds: ids, mode: z.enum(['ai', 'chromakey']), strength: int(0, 100).default(0), chromaKey: chromaKey.default({ color: '#00ff00', similarity: 0.15, blend: 0.1 }) },
    annotations,
  }, ({ assetIds, mode, strength, chromaKey }) => result(() => {
    assetIds.forEach(id => service.asset(id, 'image'))
    return service.submit(() => service.remove(assetIds, mode, strength, chromaKey))
  }))
  server.registerTool('split_objects', {
    description: 'Queue separation of disconnected opaque regions in a transparent image. This is pixel connectivity, not semantic AI detection. Returns cropped image assets and original-image bounds. Larger gapTolerance joins nearby parts; larger alphaThreshold can separate faint bridges.',
    inputSchema: { assetId: id, alphaThreshold: int(0, 254).default(128), gapTolerance: int(0, 16).default(3), minArea: int(1, 32000000).default(9), padding: int(0, 128).default(1) }, annotations,
  }, ({ assetId, ...options }) => result(() => {
    service.asset(assetId, 'image')
    return service.submit(() => service.split(assetId, options))
  }))
  server.registerTool('export_sprite', {
    description: 'Queue transparent PNG sprite sheet or ZIP of PNG frames plus JSON manifest. Array order is playback order; repeating an asset duplicates it. Default cell size is maximum source dimensions, aligned top-left. Offsets are source pixels and may clip; result reports clipped frames. Returns output metadata, cell dimensions and frame rectangles; remote mode includes signed download URLs.',
    inputSchema: { frames: z.array(z.object({ assetId: id, offsetX: int(-16384, 16384).default(0), offsetY: int(-16384, 16384).default(0) })).min(1).max(256), columns: int(1, 64).default(6), format: z.enum(['sprite', 'zip']).default('sprite'), cellWidth: int(1, 16384).optional(), cellHeight: int(1, 16384).optional() }, annotations,
  }, ({ frames, columns, format, cellWidth, cellHeight }) => result(() => {
    frames.forEach(frame => service.asset(frame.assetId, 'image'))
    return service.submit(() => service.export(frames, columns, format, cellWidth, cellHeight))
  }))
  server.registerTool('get_job', {
    description: 'Read queued/running/succeeded/failed status. On success result contains artifacts. On failure error explains the cause. IDs are session-scoped; do not retry failed work unchanged.',
    inputSchema: { jobId: id }, annotations: { ...annotations, readOnlyHint: true, idempotentHint: true },
  }, ({ jobId }) => result(() => service.getJob(jobId)))
  server.registerTool('preview_asset', {
    description: 'Return image content directly to the model, resized to fit 768x768. Use for checking background removal, object separation and final sprite layout. Original files are unchanged.',
    inputSchema: { assetId: id }, annotations: { ...annotations, readOnlyHint: true, idempotentHint: true },
  }, async ({ assetId }) => {
    try { return { content: [await service.preview(assetId)] } }
    catch (error) { return result(() => { throw error }) }
  })
  return server
}
