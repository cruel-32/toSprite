import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { zipSync } from 'fflate'
import { extractFrames, getVideoInfo, applyChromaKeyToImage, removeBackgroundFromFrames } from '../lib/ffmpeg'
import { splitIntoObjects, hasTransparency, findContentBounds } from '../lib/objectSplit'
import type { SplitOptions } from '../lib/objectSplit'
import type { ChromaKeySettings, CropArea, FrameExtractSettings } from '../lib/types'
import { TIMELINE_EXTENSIONS } from '../lib/media-formats'

const MAX_PIXELS = 32_000_000
const image = (file: string) => sharp(file, { limitInputPixels: MAX_PIXELS }).rotate()
type Asset = { id: string; path: string; kind: 'image' | 'video' | 'zip'; width?: number; height?: number; duration?: number; hasTransparency?: boolean }
type Job = { id: string; status: 'queued' | 'running' | 'succeeded' | 'failed'; result?: unknown; error?: string }

export class SpriteService {
  readonly assets = new Map<string, Asset>()
  readonly jobs = new Map<string, Job>()
  private queue: Promise<void> = Promise.resolve()
  private uploadCount = 0
  private uploadedBytes = 0
  constructor(readonly inputRoot: string, readonly outputRoot: string, private scheduler?: { tail: Promise<void> }) {}

  get busy() { return [...this.jobs.values()].some(job => job.status === 'queued' || job.status === 'running') }
  idle() { return this.queue }

  async upload(filename: string, data: Buffer) {
    if (!data.length || data.length > 100 * 1024 * 1024) throw new Error('Upload must contain 1 byte to 100 MB.')
    if (this.uploadCount >= 256 || this.uploadedBytes + data.length > 512 * 1024 * 1024) throw new Error('Session upload quota reached (256 files / 512 MB).')
    const ext = path.extname(filename).toLowerCase()
    const kind = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) ? 'image' : TIMELINE_EXTENSIONS.includes(ext) ? 'video' : null
    if (!kind) throw new Error('Unsupported image/video extension.')
    this.uploadCount++
    this.uploadedBytes += data.length
    const dest = await this.destination(ext)
    await writeFile(dest, data)
    return this.register(dest, kind)
  }

  private async destination(ext: string) {
    await mkdir(this.outputRoot, { recursive: true })
    return path.join(this.outputRoot, `${randomUUID()}${ext}`)
  }

  asset(id: string, kind?: Asset['kind']) {
    const asset = this.assets.get(id)
    if (!asset || (kind && asset.kind !== kind)) throw new Error(`Unknown ${kind ?? ''} asset: ${id}. Import it with inspect_asset first.`)
    return asset
  }

  private async register(file: string, kind: Asset['kind']): Promise<Asset> {
    const asset: Asset = { id: randomUUID(), path: file, kind }
    if (kind === 'image') {
      const { data, info } = await image(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      Object.assign(asset, { width: info.width, height: info.height, hasTransparency: hasTransparency({ data, width: info.width, height: info.height }) })
    } else if (kind === 'video') Object.assign(asset, await getVideoInfo(file))
    this.assets.set(asset.id, asset)
    return asset
  }

  async inspect(input: string) {
    const root = await realpath(this.inputRoot)
    const file = await realpath(path.resolve(root, input))
    const relative = path.relative(root, file)
    if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) throw new Error('Input must be inside TOSPRITE_INPUT_ROOT (including symlink targets).')
    const stats = await stat(file)
    if (!stats.isFile() || stats.size > 100 * 1024 * 1024) throw new Error('Input must be a file no larger than 100 MB.')
    const ext = path.extname(file).toLowerCase()
    const kind = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) ? 'image' : TIMELINE_EXTENSIONS.includes(ext) ? 'video' : null
    if (!kind) throw new Error('Supported: PNG, JPG, WebP, MP4, WebM, OGG, MOV, AVI, MKV, GIF.')
    const dest = await this.destination(ext)
    await copyFile(file, dest)
    return this.register(dest, kind)
  }

  submit(work: () => Promise<unknown>) {
    if ([...this.jobs.values()].filter(j => j.status === 'queued' || j.status === 'running').length >= 16) throw new Error('Job queue full. Wait for existing jobs to finish.')
    const job: Job = { id: randomUUID(), status: 'queued' }
    this.jobs.set(job.id, job)
    this.queue = (this.scheduler?.tail ?? this.queue).then(async () => {
      job.status = 'running'
      try { job.result = await work(); job.status = 'succeeded' }
      catch (error) { job.error = error instanceof Error ? error.message : String(error); job.status = 'failed' }
    })
    if (this.scheduler) this.scheduler.tail = this.queue
    return { jobId: job.id, status: 'queued', next: 'Call get_job with jobId until succeeded or failed.' }
  }

  getJob(id: string) {
    const job = this.jobs.get(id)
    if (!job) throw new Error('Unknown job. Jobs and asset IDs are scoped to this server process.')
    return job
  }

  async extract(id: string, settings: FrameExtractSettings, crop?: CropArea) {
    const source = this.asset(id, 'video')
    if (settings.endTime <= settings.startTime || settings.endTime > (source.duration ?? 0) + 0.05) throw new Error('Time range must be positive and within the video duration.')
    if (crop && (crop.x + crop.width > source.width! || crop.y + crop.height > source.height!)) throw new Error('Crop exceeds video dimensions.')
    const dir = await this.destination('')
    await mkdir(dir)
    const files = await extractFrames(source.path, dir, settings, crop)
    if (!files.length) throw new Error('No frames extracted. Adjust time range or FPS.')
    const frames = []
    for (const file of files) frames.push(await this.register(file, 'image'))
    return { frameCount: frames.length, frames }
  }

  async remove(ids: string[], mode: 'ai' | 'chromakey', strength: number, chromaKey: ChromaKeySettings) {
    const sources = ids.map(id => this.asset(id, 'image'))
    const frames = []
    for (const source of sources) {
      const dest = await this.destination('.png')
      if (mode === 'ai') {
        await image(source.path).png().toFile(dest)
        await removeBackgroundFromFrames([dest], strength)
      } else await applyChromaKeyToImage(source.path, dest, chromaKey)
      frames.push(await this.register(dest, 'image'))
    }
    return { frameCount: frames.length, frames }
  }

  async split(id: string, options: SplitOptions) {
    const source = this.asset(id, 'image')
    const { data, info } = await image(source.path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const pixels = { data, width: info.width, height: info.height }
    if (!hasTransparency(pixels)) throw new Error('Image has no transparency. Remove its background before splitting.')
    const bounds = splitIntoObjects(pixels, options)
    if (bounds.length > 256) throw new Error('More than 256 objects detected. Increase minArea or gapTolerance.')
    const objects = []
    for (const box of bounds) {
      const dest = await this.destination('.png')
      await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: box.x, top: box.y, width: box.width, height: box.height }).png().toFile(dest)
      objects.push({ ...await this.register(dest, 'image'), bounds: box })
    }
    return { objectCount: objects.length, contentBounds: findContentBounds(pixels), objects }
  }

  async export(items: { assetId: string; offsetX: number; offsetY: number }[], columns: number, format: 'sprite' | 'zip', cellWidth?: number, cellHeight?: number) {
    const sources = items.map(item => this.asset(item.assetId, 'image'))
    const width = cellWidth ?? Math.max(...sources.map(a => a.width!))
    const height = cellHeight ?? Math.max(...sources.map(a => a.height!))
    const rows = Math.ceil(items.length / columns)
    const totalPixels = format === 'sprite' ? width * columns * height * rows : width * height * items.length
    if (totalPixels > MAX_PIXELS) throw new Error('Output exceeds 32 million pixels. Reduce dimensions or frame count.')
    const buffers: Buffer[] = []
    const frames: { index: number; assetId: string; x: number; y: number; width: number; height: number; offsetX: number; offsetY: number; clipped: boolean }[] = []
    for (let i = 0; i < items.length; i++) {
      const source = sources[i], item = items[i]
      const left = Math.max(0, item.offsetX), top = Math.max(0, item.offsetY)
      const cropX = Math.max(0, -item.offsetX), cropY = Math.max(0, -item.offsetY)
      const visibleWidth = Math.min(source.width! - cropX, width - left)
      const visibleHeight = Math.min(source.height! - cropY, height - top)
      const canvas = sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      if (visibleWidth > 0 && visibleHeight > 0) {
        const input = await image(source.path).extract({ left: cropX, top: cropY, width: visibleWidth, height: visibleHeight }).png().toBuffer()
        canvas.composite([{ input, left, top }])
      }
      buffers.push(await canvas.png().toBuffer())
      frames.push({ index: i, assetId: source.id, x: (i % columns) * width, y: Math.floor(i / columns) * height, width, height, offsetX: item.offsetX, offsetY: item.offsetY, clipped: cropX > 0 || cropY > 0 || left + source.width! > width || top + source.height! > height })
    }
    const manifest = { frameCount: frames.length, columns, rows, cellWidth: width, cellHeight: height, frames }
    const dest = await this.destination(format === 'sprite' ? '.png' : '.zip')
    if (format === 'sprite') {
      await sharp({ create: { width: width * columns, height: height * rows, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(buffers.map((input, i) => ({ input, left: frames[i].x, top: frames[i].y }))).png().toFile(dest)
    } else {
      const files: Record<string, Uint8Array> = { 'manifest.json': Buffer.from(JSON.stringify(manifest, null, 2)) }
      buffers.forEach((buffer, i) => { files[`frame_${String(i + 1).padStart(4, '0')}.png`] = buffer })
      await writeFile(dest, zipSync(files))
    }
    const manifestPath = `${dest}.json`
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2))
    return { asset: await this.register(dest, format === 'sprite' ? 'image' : 'zip'), manifestPath, ...manifest }
  }

  async preview(id: string) {
    const asset = this.asset(id, 'image')
    const data = await image(asset.path).resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).png().toBuffer()
    return { type: 'image' as const, data: data.toString('base64'), mimeType: 'image/png' }
  }
}
