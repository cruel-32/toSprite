import { exec } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs/promises'
import * as path from 'path'
import { sharpenAlphaChannel } from './alpha'
import type { ChromaKeySettings, CropArea, FrameExtractSettings, OutputOptions } from './types'

const execAsync = promisify(exec)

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
    await execAsync('ffmpeg -version')
    return true
  } catch {
    return false
  }
}

export async function getVideoInfo(inputPath: string): Promise<VideoInfo> {
  const cmd = `ffprobe -v quiet -print_format json -show_format -show_streams "${inputPath}"`

  try {
    const { stdout } = await execAsync(cmd)
    const data = JSON.parse(stdout)

    const videoStream = data.streams?.find((s: { codec_type: string }) => s.codec_type === 'video')

    return {
      duration: parseFloat(data.format?.duration || '0'),
      width: videoStream?.width || 0,
      height: videoStream?.height || 0,
    }
  } catch (error: unknown) {
    const err = error as { stderr?: string }
    if (err.stderr?.includes('command not found') || err.stderr?.includes('not recognized')) {
      throw new FFmpegNotFoundError()
    }
    console.error('Error getting video info:', error)
    throw new Error('비디오 정보를 가져오지 못했어요')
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

export async function extractFrames(
  inputPath: string,
  outputDir: string,
  frameSettings: FrameExtractSettings,
  crop?: CropArea,
  chromaKey?: ChromaKeySettings
): Promise<string[]> {
  // Check FFmpeg first
  const isFFmpegInstalled = await checkFFmpegInstalled()
  if (!isFFmpegInstalled) {
    throw new FFmpegNotFoundError()
  }

  const { startTime, endTime, fps, maxFrames } = frameSettings

  // Calculate duration for extraction
  const duration = endTime - startTime

  // Build filter chain
  const filters: string[] = []

  // Add crop filter if specified
  if (crop) {
    filters.push(`crop=${crop.width}:${crop.height}:${crop.x}:${crop.y}`)
  }

  // Add fps filter
  filters.push(`fps=${fps}`)

  // Chroma key: remove a solid-color (e.g. green screen) background and suppress
  // its color spill, right here during extraction instead of a separate AI pass.
  if (chromaKey) {
    const hex = sanitizeHexColor(chromaKey.color)
    const similarity = Math.max(0.00001, Math.min(1, Number(chromaKey.similarity) || 0.15)).toFixed(4)
    const blend = Math.max(0, Math.min(1, Number(chromaKey.blend) || 0.1)).toFixed(4)
    filters.push(`chromakey=0x${hex}:${similarity}:${blend}`)

    const dominant = getDominantChannel(hex)
    if (dominant !== 'red') {
      filters.push(`despill=type=${dominant}:mix=0.6:expand=0`)
    }

    filters.push('format=rgba')
  }

  const filterString = filters.length > 0 ? `-vf "${filters.join(',')}"` : ''

  // Build ffmpeg command
  const outputPattern = path.join(outputDir, 'frame_%04d.png')
  const cmd = `ffmpeg -y -ss ${startTime} -i "${inputPath}" -t ${duration} ${filterString} -frames:v ${maxFrames} "${outputPattern}"`

  try {
    await execAsync(cmd, { maxBuffer: 50 * 1024 * 1024 })

    // Get list of generated frames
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
 * Replaces each PNG frame in place with a version whose background has been
 * removed (transparent alpha channel). Loaded dynamically since it pulls in
 * onnxruntime-node's native binding, which we don't want to load for every
 * request that doesn't use this feature.
 */
export async function removeBackgroundFromFrames(framePaths: string[], strength = 0): Promise<void> {
  let removeBackground: typeof import('@imgly/background-removal-node').removeBackground
  let sharp: typeof import('sharp')

  try {
    ;({ removeBackground } = await import('@imgly/background-removal-node'))
    sharp = (await import('sharp')).default
  } catch (error) {
    console.error('Failed to load background removal module:', error)
    throw new BackgroundRemovalError()
  }

  for (const framePath of framePaths) {
    try {
      const resultBlob = await removeBackground(framePath, {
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
  const qualityParam = imageFormat === 'jpg' ? `-q:v ${Math.floor((100 - quality) / 3)}` : ''
  // Force an alpha-capable pixel format so transparent (background-removed) frames survive the tile filter
  const pixFmtParam = imageFormat === 'png' ? '-pix_fmt rgba' : ''

  // Create sprite using tile filter
  const inputPattern = path.join(path.dirname(framePaths[0]), 'frame_%04d.png')

  const cmd = `ffmpeg -y -i "${inputPattern}" -filter_complex "tile=${spriteColumns}x${rows}" ${pixFmtParam} ${qualityParam} "${outputPath}"`

  try {
    await execAsync(cmd, { maxBuffer: 100 * 1024 * 1024 })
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
  const tempDir = path.dirname(outputPath)
  const zipContentDir = path.join(tempDir, 'zip_content')

  // Create directory for zip content
  await fs.mkdir(zipContentDir, { recursive: true })

  // Convert frames if needed (jpg) or copy (png)
  for (let i = 0; i < framePaths.length; i++) {
    const inputPath = framePaths[i]
    const outputFileName = `frame_${String(i + 1).padStart(4, '0')}.${imageFormat}`
    const framePath = path.join(zipContentDir, outputFileName)

    if (imageFormat === 'jpg') {
      const qualityParam = Math.floor((100 - quality) / 3)
      await execAsync(`ffmpeg -y -i "${inputPath}" -q:v ${qualityParam} "${framePath}"`)
    } else {
      await fs.copyFile(inputPath, framePath)
    }
  }

  // Create zip archive
  try {
    await execAsync(`cd "${zipContentDir}" && zip -r "${outputPath}" .`)
  } catch (error: unknown) {
    const err = error as { stderr?: string }
    if (err.stderr?.includes('command not found')) {
      // Fallback: try using tar if zip is not available
      try {
        await execAsync(`cd "${zipContentDir}" && tar -cvf "${outputPath.replace('.zip', '.tar')}" .`)
      } catch {
        throw new Error('zip과 tar 명령을 모두 사용할 수 없어요')
      }
    } else {
      throw error
    }
  }

  // Clean up
  await fs.rm(zipContentDir, { recursive: true, force: true })
}

export async function cleanupTempFiles(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true })
  } catch (error) {
    console.error('Error cleaning up temp files:', error)
  }
}
