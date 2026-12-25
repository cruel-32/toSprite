import { execFile } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs/promises'
import * as path from 'path'
import { sharpenAlphaChannel } from './alpha'
import { ffmpegPath, ffprobePath } from './media-binaries'
import { zipSync } from 'fflate'
import { pathToFileURL } from 'node:url'
import type { ChromaKeySettings, CropArea, FrameExtractSettings, OutputOptions, TrimVideoFormat } from './types'

const execFileAsync = promisify(execFile)

export interface VideoInfo {
  duration: number
  width: number
  height: number
}

export class FFmpegNotFoundError extends Error {
  constructor() {
    super('FFmpeg가 설치되어 있지 않아요. FFmpeg를 설치하거나 Docker를 사용해주세요.')
    this.name = 'FFmpegNotFoundError'
  }
}

export class BackgroundRemovalError extends Error {
  constructor(message = '프레임에서 배경을 제거하는 데 실패했어요.') {
    super(message)
    this.name = 'BackgroundRemovalError'
  }
}

export async function checkFFmpegInstalled(): Promise<boolean> {
  try {
    await execFileAsync(ffmpegPath(), ['-version'])
    return true
  } catch {
    return false
  }
}

export async function getVideoInfo(inputPath: string): Promise<VideoInfo> {
  try {
    const { stdout } = await execFileAsync(ffprobePath(), ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', inputPath], { timeout: 30_000 })
    const data = JSON.parse(stdout)

    const videoStream = data.streams?.find((s: { codec_type: string }) => s.codec_type === 'video')

    return {
      duration: parseFloat(data.format?.duration || '0'),
      width: videoStream?.width || 0,
      height: videoStream?.height || 0,
    }
  } catch (error: unknown) {
    const err = error as { stderr?: string; code?: string }
    if (err.code === 'ENOENT' || err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error getting video info:', error)
    throw new Error('비디오 정보를 가져오지 못했어요')
  }
}

/** Browser playback only. Extraction always uses the original GIF to retain
 * its pixels, transparency, disposal behavior and variable frame delays. */
export async function createGifPlayback(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync(ffmpegPath(), [
    '-y', '-ignore_loop', '1', '-i', inputPath, '-an',
    '-c:v', 'libvpx-vp9', '-lossless', '1', '-pix_fmt', 'yuva420p',
    '-auto-alt-ref', '0', '-fps_mode', 'vfr', outputPath,
  ], { maxBuffer: 100 * 1024 * 1024, timeout: 600_000 })
}

/**
 * Trims a video to the exact [startTime, endTime] range and encodes it into
 * the requested format (mp4, webm, mov, or gif) so the cut is frame-accurate
 * rather than snapped to keyframes.
 */
export async function trimVideo(
  inputPath: string,
  outputPath: string,
  startTime: number,
  endTime: number,
  format: TrimVideoFormat = 'mp4',
  crop?: CropArea
): Promise<void> {
  const isFFmpegInstalled = await checkFFmpegInstalled()
  if (!isFFmpegInstalled) {
    throw new FFmpegNotFoundError()
  }

  const duration = endTime - startTime
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime < 0 || duration <= 0) {
    throw new Error('올바른 시작 시간과 종료 시간을 지정해주세요.')
  }

  const cropFilter = crop
    ? `crop=${Math.round(crop.width)}:${Math.round(crop.height)}:${Math.round(crop.x)}:${Math.round(crop.y)}`
    : null

  let formatArgs: string[]
  switch (format) {
    case 'mp4':
    case 'mov': {
      const vf = [cropFilter, 'pad=ceil(iw/2)*2:ceil(ih/2)*2'].filter(Boolean).join(',')
      formatArgs = [
        '-map', '0:v:0',
        '-map', '0:a?',
        '-vf', vf,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-movflags', '+faststart',
      ]
      break
    }
    case 'webm':
      formatArgs = [
        '-map', '0:v:0',
        '-map', '0:a?',
        ...(cropFilter ? ['-vf', cropFilter] : []),
        '-c:v', 'libvpx-vp9',
        '-crf', '28',
        '-b:v', '0',
        '-deadline', 'realtime',
        '-cpu-used', '4',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'libopus',
      ]
      break
    case 'gif':
      formatArgs = [
        '-map', '0:v:0',
        '-an',
        '-vf', `${cropFilter ? `${cropFilter},` : ''}split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5`,
        '-loop', '0',
      ]
      break
  }

  try {
    await execFileAsync(ffmpegPath(), [
      '-y',
      '-ss', String(startTime),
      '-i', inputPath,
      '-t', String(duration),
      ...formatArgs,
      outputPath,
    ], { maxBuffer: 100 * 1024 * 1024, timeout: 600_000 })
  } catch (error: unknown) {
    const err = error as { stderr?: string; code?: string }
    if (err.code === 'ENOENT' || err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error trimming video:', error)
    throw new Error('비디오 구간 자르기에 실패했어요')
  }
}

/** Strictly validates a color string before it's interpolated into a shell command. */
function sanitizeHexColor(input: string): string {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(input.trim())
  return match ? match[1].toUpperCase() : '00FF00'
}

function getDominantChannel(hex: string): 'red' | 'green' | 'blue' {
  const r = parseInt(hex.substring(0, 2), 16)
  const g = parseInt(hex.substring(2, 4), 16)
  const b = parseInt(hex.substring(4, 6), 16)
  if (g >= r && g >= b) return 'green'
  if (b >= r && b >= g) return 'blue'
  return 'red'
}

/**
 * The chromakey+despill filter chain, shared by the full-video extraction
 * path and the single-frame preview endpoint so both ever produce identical
 * results for the same settings.
 */
function buildChromaKeyFilters(chromaKey: ChromaKeySettings): string[] {
  const hex = sanitizeHexColor(chromaKey.color)
  const similarity = Math.max(0.00001, Math.min(1, Number(chromaKey.similarity) || 0.15)).toFixed(4)
  const blend = Math.max(0, Math.min(1, Number(chromaKey.blend) || 0.1)).toFixed(4)
  const filters = [`chromakey=0x${hex}:${similarity}:${blend}`]

  const dominant = getDominantChannel(hex)
  if (dominant !== 'red') {
    filters.push(`despill=type=${dominant}:mix=0.6:expand=0`)
  }

  filters.push('format=rgba')
  return filters
}

/**
 * Extracts frames from a single video, applying crop/chroma-key and the
 * [startTime, endTime] sub-range, then sampling at `fps`.
 */
export async function extractFrames(
  inputPath: string,
  outputDir: string,
  frameSettings: FrameExtractSettings,
  crop?: CropArea,
  chromaKey?: ChromaKeySettings
): Promise<string[]> {
  const isFFmpegInstalled = await checkFFmpegInstalled()
  if (!isFFmpegInstalled) {
    throw new FFmpegNotFoundError()
  }

  const { startTime, endTime, fps, maxFrames } = frameSettings
  const outputPattern = path.join(outputDir, 'frame_%04d.png')

  const filters: string[] = [
    `trim=start=${startTime}:end=${endTime}`,
    'setpts=PTS-STARTPTS',
  ]

  if (crop) {
    filters.push(`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`)
  }

  if (chromaKey) {
    filters.push(...buildChromaKeyFilters(chromaKey))
  }

  filters.push(`fps=${fps}`)

  try {
    const inputOptions = path.extname(inputPath).toLowerCase() === '.gif' ? ['-ignore_loop', '1'] : []
    const frameLimitArgs = maxFrames > 0 ? ['-frames:v', String(maxFrames)] : []
    await execFileAsync(ffmpegPath(), ['-y', ...inputOptions, '-i', inputPath, '-vf', filters.join(','), ...frameLimitArgs, outputPattern], { maxBuffer: 100 * 1024 * 1024, timeout: 600_000 })

    const files = await fs.readdir(outputDir)
    const frameFiles = files
      .filter(f => f.startsWith('frame_') && f.endsWith('.png'))
      .sort()
      .map(f => path.join(outputDir, f))

    return frameFiles
  } catch (error: unknown) {
    const err = error as { stderr?: string }
    if (err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error extracting frames:', error)
    throw new Error('프레임 추출에 실패했어요')
  }
}

/**
 * Applies the same chromakey+despill chain as `extractFrames` to a single
 * still image. Used by the single-frame preview/download endpoint so it
 * shares the exact ffmpeg filter (and thus exact result) with what
 * generation actually produces, instead of an approximation.
 */
export async function applyChromaKeyToImage(
  srcPath: string,
  destPath: string,
  chromaKey: ChromaKeySettings
): Promise<void> {
  const isFFmpegInstalled = await checkFFmpegInstalled()
  if (!isFFmpegInstalled) {
    throw new FFmpegNotFoundError()
  }

  const filters = buildChromaKeyFilters(chromaKey)
  try {
    await execFileAsync(ffmpegPath(), ['-y', '-i', srcPath, '-vf', filters.join(','), destPath], { maxBuffer: 100 * 1024 * 1024, timeout: 600_000 })
  } catch (error: unknown) {
    const err = error as { stderr?: string }
    if (err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error applying chroma key to image:', error)
    throw new Error('크로마키 적용에 실패했어요')
  }
}

/**
 * Replaces each PNG frame in place with a version whose background has been
 * removed (transparent alpha channel). Loaded dynamically since it pulls in
 * onnxruntime-node's native binding, which we don't want to load for every
 * request that doesn't use this feature.
 */
export async function removeBackgroundFromFrames(framePaths: string[], strength = 0): Promise<void> {
  let removeBackground: typeof import('@imgly/background-removal-node').removeBackground
  let sharp: typeof import('sharp')['default']

  try {
    ;({ removeBackground } = await import('@imgly/background-removal-node'))
    sharp = (await import('sharp')).default
  } catch (error) {
    console.error('Failed to load background removal module:', error)
    throw new BackgroundRemovalError()
  }

  for (const framePath of framePaths) {
    try {
      // IMG.LY defaults to cwd-relative resources and parses strings as URLs.
      // Explicit resource URLs and a Blob work with Windows paths and MCP hosts
      // launched from a directory other than this repository.
      const publicPath = pathToFileURL(path.dirname(require.resolve('@imgly/background-removal-node')) + path.sep).href
      const source = new Blob([new Uint8Array(await fs.readFile(framePath))], { type: 'image/png' })
      const resultBlob = await removeBackground(source, {
        publicPath,
        model: 'small',
        output: { format: 'image/png' },
      })
      let buffer: Buffer = Buffer.from(await resultBlob.arrayBuffer())

      if (strength > 0) {
        const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        sharpenAlphaChannel(data, strength)
        buffer = await sharp(data, {
          raw: { width: info.width, height: info.height, channels: 4 }
        }).png().toBuffer()
      }

      await fs.writeFile(framePath, buffer)
    } catch (error) {
      console.error(`Failed to remove background for frame ${framePath}:`, error)
      throw new BackgroundRemovalError()
    }
  }
}

/**
 * Writes `srcPath` to `destPath` shifted by (offsetX, offsetY) within a canvas
 * of the same size — content pushed past an edge is clipped, and the space
 * revealed on the opposite edge is filled in (transparent if the source frame
 * already has an alpha channel, opaque black otherwise). A no-op offset just
 * copies.
 *
 * Deliberately preserves the source's own channel count (RGB vs RGBA) rather
 * than always forcing RGBA: createSpriteSheet feeds the whole frame sequence
 * to ffmpeg as an image2 sequence, and a pixel-format change partway through
 * that sequence (e.g. one RGBA frame among otherwise-RGB frames) desyncs
 * ffmpeg's demuxer — it silently drops a frame, shifting everything after it.
 */
export async function applyFrameOffset(
  srcPath: string,
  destPath: string,
  offsetX: number,
  offsetY: number
): Promise<void> {
  if (offsetX === 0 && offsetY === 0) {
    await fs.copyFile(srcPath, destPath)
    return
  }

  const sharp = (await import('sharp')).default
  const metadata = await sharp(srcPath).metadata()
  const width = metadata.width ?? 0
  const height = metadata.height ?? 0
  if (width === 0 || height === 0) {
    await fs.copyFile(srcPath, destPath)
    return
  }

  const hasAlpha = metadata.hasAlpha ?? false

  const pipeline = sharp({
    create: hasAlpha
      ? { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
      : { width, height, channels: 3, background: { r: 0, g: 0, b: 0 } },
  }).composite([{ input: srcPath, left: Math.round(offsetX), top: Math.round(offsetY) }])

  // sharp's compositor always promotes its internal pipeline to RGBA
  // regardless of the base canvas's declared channel count — drop it back
  // down explicitly when the source never had one, to match the plain-copy
  // frames elsewhere in the same sequence (see the comment above).
  if (!hasAlpha) {
    pipeline.removeAlpha()
  }

  await pipeline.png().toFile(destPath)
}

export async function createSpriteSheet(
  framePaths: string[],
  outputPath: string,
  options: OutputOptions
): Promise<void> {
  const { spriteColumns, spriteRows, imageFormat, quality } = options

  if (framePaths.length === 0) {
    throw new Error('스프라이트 시트를 만들 프레임이 없어요')
  }

  // Calculate rows based on frame count and columns
  const totalFrames = framePaths.length
  const rows = spriteRows > 0 ? spriteRows : Math.ceil(totalFrames / spriteColumns)

  // Build ffmpeg command for sprite sheet
  const qualityArgs = imageFormat === 'jpg' ? ['-q:v', String(Math.floor((100 - quality) / 3))] : []
  // Force an alpha-capable pixel format so transparent (background-removed) frames survive the tile filter
  const pixFmtArgs = imageFormat === 'png' ? ['-pix_fmt', 'rgba'] : []

  // Create sprite using tile filter
  const inputPattern = path.join(path.dirname(framePaths[0]), 'frame_%04d.png')

  try {
    await execFileAsync(ffmpegPath(), ['-y', '-i', inputPattern, '-filter_complex', `tile=${spriteColumns}x${rows}`, ...pixFmtArgs, ...qualityArgs, '-frames:v', '1', outputPath], { maxBuffer: 100 * 1024 * 1024, timeout: 600_000 })
  } catch (error: unknown) {
    const err = error as { stderr?: string }
    if (err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error creating sprite sheet:', error)
    throw new Error('스프라이트 시트 생성에 실패했어요')
  }
}

export async function createZipArchive(
  framePaths: string[],
  outputPath: string,
  imageFormat: 'png' | 'jpg',
  quality: number
): Promise<void> {
  const files: Record<string, Uint8Array> = {}
  const sharp = (await import('sharp')).default
  for (let i = 0; i < framePaths.length; i++) {
    const outputFileName = `frame_${String(i + 1).padStart(4, '0')}.${imageFormat}`
    files[outputFileName] = imageFormat === 'jpg'
      ? await sharp(framePaths[i]).flatten({ background: '#000000' }).jpeg({ quality: Math.max(1, Math.min(100, Math.round(quality))) }).toBuffer()
      : await fs.readFile(framePaths[i])
  }
  await fs.writeFile(outputPath, zipSync(files))
}

export async function cleanupTempFiles(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true })
  } catch (error) {
    console.error('Error cleaning up temp files:', error)
  }
}
