import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, symlink, unlink } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import sharp from 'sharp'
import { unzipSync } from 'fflate'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { SpriteService } from '../mcp/service'
import { createServer } from '../mcp/server'
import { ffmpegPath, ffprobePath } from '../lib/media-binaries'
import { createSpriteSheet, createZipArchive } from '../lib/ffmpeg'

async function fixture() {
  const base = path.resolve('tmp')
  await mkdir(base, { recursive: true })
  const root = await mkdtemp(path.join(base, 'mcp-test-'))
  const pixels = Buffer.alloc(12 * 8 * 4)
  for (let y = 1; y < 4; y++) for (const [x0, color] of [[1, [255, 0, 0]], [8, [0, 0, 255]]] as const) {
    for (let x = x0; x < x0 + 2; x++) pixels.set([...color, 255], (y * 12 + x) * 4)
  }
  await sharp(pixels, { raw: { width: 12, height: 8, channels: 4 } }).png().toFile(path.join(root, 'objects.png'))
  return { root, service: new SpriteService(root, path.join(root, 'output')) }
}

test('MCP tool workflow preserves pixels, ordering, transparency, duplicate frames and ZIP contents', async () => {
  const { root, service } = await fixture()
  const server = createServer(service)
  const client = new Client({ name: 'test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  try {
    assert.equal((await client.listTools()).tools.length, 7)
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await client.callTool({ name, arguments: args })
      assert.notEqual(response.isError, true, JSON.stringify(response))
      return (response.structuredContent as { result: any }).result
    }
    const wait = async (submission: { jobId: string }) => {
      for (let i = 0; i < 200; i++) {
        const job = await call('get_job', { jobId: submission.jobId })
        if (job.status === 'failed') assert.fail(job.error)
        if (job.status === 'succeeded') return job.result
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      assert.fail('Job timed out')
    }
    const sourceBytes = await readFile(path.join(root, 'objects.png'))
    const asset = await call('inspect_asset', { path: 'objects.png' })
    assert.equal(asset.hasTransparency, true)
    const split = await wait(await call('split_objects', { assetId: asset.id, gapTolerance: 0, padding: 0, minArea: 1 }))
    assert.equal(split.objectCount, 2)
    assert.deepEqual(split.objects.map((o: any) => o.bounds), [{ x: 1, y: 1, width: 2, height: 3 }, { x: 8, y: 1, width: 2, height: 3 }])
    const frames = [{ assetId: split.objects[1].id }, { assetId: split.objects[0].id, offsetX: -1 }, { assetId: split.objects[1].id }]
    const exported = await wait(await call('export_sprite', { frames, columns: 2 }))
    assert.equal(exported.rows, 2)
    assert.equal(exported.frames[1].clipped, true)
    const { data, info } = await sharp(exported.asset.path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.equal(info.width, 4)
    assert.equal(info.height, 6)
    assert.deepEqual([...data.subarray(0, 4)], [0, 0, 255, 255])
    assert.deepEqual([...data.subarray(8, 12)], [255, 0, 0, 255])
    assert.equal(data[15], 0) // clipped red frame leaves transparent second column
    assert.equal(data[data.length - 1], 0) // unused final grid cell
    const zipped = await wait(await call('export_sprite', { frames, columns: 2, format: 'zip' }))
    const entries = unzipSync(await readFile(zipped.asset.path))
    assert.equal(Object.keys(entries).length, 4)
    assert.equal(JSON.parse(Buffer.from(entries['manifest.json']).toString()).frameCount, 3)
    assert.deepEqual(entries['frame_0001.png'], entries['frame_0003.png'])
    const preview = await client.callTool({ name: 'preview_asset', arguments: { assetId: exported.asset.id } })
    assert.equal((preview.content as { type: string }[])[0].type, 'image')
    assert.deepEqual(await readFile(path.join(root, 'objects.png')), sourceBytes)
    const invalid = await client.callTool({ name: 'export_sprite', arguments: { frames, columns: 0 } })
    assert.equal(invalid.isError, true)
    const oversized = await wait(await call('export_sprite', { frames: [{ assetId: asset.id, offsetX: 100 }], columns: 1 }))
    assert.equal(oversized.frames[0].clipped, true)
  } finally { await client.close(); await server.close() }
})

test('path boundary, opaque input, size limits and failed jobs are actionable', async () => {
  const { root, service } = await fixture()
  await assert.rejects(service.inspect('../../package.json'), /TOSPRITE_INPUT_ROOT/)
  await symlink(path.resolve('.'), path.join(root, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')
  try { await assert.rejects(service.inspect('outside/package.json'), /TOSPRITE_INPUT_ROOT/) }
  finally { await unlink(path.join(root, 'outside')) }
  const opaque = path.join(root, 'opaque.png')
  await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toFile(opaque)
  const asset = await service.inspect('opaque.png')
  await assert.rejects(service.split(asset.id, {}), /no transparency/)
  await assert.rejects(service.export([{ assetId: asset.id, offsetX: 0, offsetY: 0 }], 64, 'sprite', 16384, 16384), /32 million/)
  assert.throws(() => service.asset('missing'), /Unknown/)
  const submission = service.submit(async () => { throw new Error('expected failure') })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(service.getJob(submission.jobId).status, 'failed')
  assert.equal(service.getJob(submission.jobId).error, 'expected failure')
  await writeFile(path.join(root, 'broken.png'), 'not an image')
  await assert.rejects(service.inspect('broken.png'))
})

test('stdio process negotiates MCP and handles real tool requests', async () => {
  const { root } = await fixture()
  const { stdout } = await promisify(execFile)(process.execPath, [path.resolve('scripts/mcp-config.mjs')], {
    env: { ...process.env, TOSPRITE_INPUT_ROOT: root, TOSPRITE_OUTPUT_DIR: path.join(root, 'stdio-output') },
  })
  const config = JSON.parse(stdout).mcpServers.tosprite
  const transport = new StdioClientTransport({
    command: config.command,
    args: config.args,
    cwd: root,
    env: config.env,
    stderr: 'pipe',
  })
  const client = new Client({ name: 'stdio-test', version: '1' })
  try {
    await client.connect(transport)
    assert.equal((await client.listTools()).tools.length, 7)
    const response = await client.callTool({ name: 'inspect_asset', arguments: { path: 'objects.png' } })
    assert.notEqual(response.isError, true)
    assert.equal((response.structuredContent as any).result.width, 12)
  } finally { await client.close() }
})

test('FFmpeg extracts a real video and chromakey preserves alpha', async (t) => {
  const run = promisify(execFile)
  try { await run(ffmpegPath(), ['-version']); await run(ffprobePath(), ['-version']) }
  catch { t.skip('FFmpeg/ffprobe are not installed; image-only MCP tests still run.'); return }
  const { root, service } = await fixture()
  await run(ffmpegPath(), ['-y', '-f', 'lavfi', '-i', 'color=c=green:s=32x32:r=4:d=1', '-pix_fmt', 'yuv420p', path.join(root, 'video.mp4')])
  const video = await service.inspect('video.mp4')
  const extracted = await service.extract(video.id, { startTime: 0, endTime: 1, fps: 4, maxFrames: 4 })
  assert.equal(extracted.frameCount, 4)
  assert.equal(extracted.frames[0].width, 32)
  const keyed = await service.remove([extracted.frames[0].id], 'chromakey', 0, { color: '#008000', similarity: 0.2, blend: 0.1 })
  assert.equal(keyed.frames[0].hasTransparency, true)
  const sprite = path.join(root, 'web-sprite.png')
  await createSpriteSheet(extracted.frames.map(frame => frame.path), sprite, {
    format: 'sprite', spriteColumns: 2, spriteRows: 0, imageFormat: 'png', quality: 90,
    removeBackground: false, backgroundRemovalMode: 'chromakey', backgroundRemovalStrength: 0,
    chromaKey: { color: '#008000', similarity: 0.2, blend: 0.1 },
  })
  const metadata = await sharp(sprite).metadata()
  assert.equal(metadata.width, 64)
  assert.equal(metadata.height, 64)
  const zip = path.join(root, 'web-frames.zip')
  await createZipArchive(extracted.frames.map(frame => frame.path), zip, 'jpg', 90)
  const entries = unzipSync(await readFile(zip))
  assert.equal(Object.keys(entries).length, 4)
  assert.equal((await sharp(entries['frame_0001.jpg']).metadata()).format, 'jpeg')
  await assert.rejects(service.extract(video.id, { startTime: 1, endTime: 0, fps: 4, maxFrames: 4 }), /Time range/)
})
