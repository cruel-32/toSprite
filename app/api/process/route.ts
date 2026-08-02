import { NextRequest, NextResponse } from 'next/server'
import { readFile, mkdir, rm, writeFile } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import {
  extractFrames,
  createSpriteSheet,
  createZipArchive,
  cleanupTempFiles,
  checkFFmpegInstalled,
  removeBackgroundFromFrames,
  FFmpegNotFoundError,
  BackgroundRemovalError
} from '@/lib/ffmpeg'
import type { ProcessingRequest } from '@/lib/types'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const OUTPUT_DIR = process.env.OUTPUT_DIR || '/tmp/output'

export async function POST(request: NextRequest) {
  let tempDir: string | null = null

  try {
    // Check FFmpeg availability first
    const ffmpegAvailable = await checkFFmpegInstalled()
    if (!ffmpegAvailable) {
      return NextResponse.json(
        {
          success: false,
          error: '서버에 FFmpeg가 설치되어 있지 않아요. Docker로 실행해주세요: docker-compose up --build'
        },
        { status: 500 }
      )
    }

    const body: ProcessingRequest = await request.json()
    const { videoId, crop, frameSettings } = body

    // Transparency requires an alpha channel: force PNG whenever background removal is on
    const outputOptions = body.outputOptions.removeBackground
      ? { ...body.outputOptions, imageFormat: 'png' as const }
      : body.outputOptions

    // Validate input
    if (!videoId) {
      return NextResponse.json(
        { success: false, error: '비디오 ID가 필요해요' },
        { status: 400 }
      )
    }

    // Check if video exists
    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)
    if (!existsSync(metadataPath)) {
      return NextResponse.json(
        { success: false, error: '비디오를 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const metadataContent = await readFile(metadataPath, 'utf-8')
    const metadata = JSON.parse(metadataContent)

    if (!existsSync(metadata.filepath)) {
      return NextResponse.json(
        { success: false, error: '비디오 파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    // Create output directories
    const downloadId = uuidv4()
    tempDir = path.join(OUTPUT_DIR, downloadId)
    await mkdir(tempDir, { recursive: true })

    const framesDir = path.join(tempDir, 'frames')
    await mkdir(framesDir, { recursive: true })

    const useChromaKey = outputOptions.removeBackground && outputOptions.backgroundRemovalMode === 'chromakey'

    // Extract frames. Chroma key runs right here as part of the ffmpeg filter
    // chain (fast, one pass); the AI path instead post-processes afterward.
    const framePaths = await extractFrames(
      metadata.filepath,
      framesDir,
      frameSettings,
      crop || undefined,
      useChromaKey ? outputOptions.chromaKey : undefined
    )

    if (framePaths.length === 0) {
      await cleanupTempFiles(tempDir)
      return NextResponse.json(
        { success: false, error: '추출된 프레임이 없어요. 시간 구간 설정을 확인해주세요.' },
        { status: 400 }
      )
    }

    if (outputOptions.removeBackground && outputOptions.backgroundRemovalMode === 'ai') {
      await removeBackgroundFromFrames(framePaths, outputOptions.backgroundRemovalStrength)
    }

    // Generate output based on format
    let outputFilename: string
    let outputPath: string

    if (outputOptions.format === 'sprite') {
      const ext = outputOptions.imageFormat === 'jpg' ? 'jpg' : 'png'
      outputFilename = `sprite.${ext}`
      outputPath = path.join(tempDir, outputFilename)

      await createSpriteSheet(framePaths, outputPath, outputOptions)
    } else {
      outputFilename = 'frames.zip'
      outputPath = path.join(tempDir, outputFilename)

      await createZipArchive(
        framePaths,
        outputPath,
        outputOptions.imageFormat,
        outputOptions.quality
      )
    }

    // Clean up frame files
    await rm(framesDir, { recursive: true, force: true })

    // Store output metadata
    const outputMetadata = {
      id: downloadId,
      filename: outputFilename,
      filepath: outputPath,
      format: outputOptions.format,
      frameCount: framePaths.length,
      createdAt: new Date().toISOString()
    }
    await mkdir(OUTPUT_DIR, { recursive: true })
    const outputMetadataPath = path.join(OUTPUT_DIR, `${downloadId}.json`)
    await writeFile(outputMetadataPath, JSON.stringify(outputMetadata, null, 2))

    return NextResponse.json({
      success: true,
      downloadId,
      frameCount: framePaths.length
    })
  } catch (error) {
    console.error('Processing error:', error)

    // Clean up on error
    if (tempDir) {
      await cleanupTempFiles(tempDir)
    }

    // Handle specific errors
    if (error instanceof FFmpegNotFoundError) {
      return NextResponse.json(
        {
          success: false,
          error: '서버에 FFmpeg가 설치되어 있지 않아요. Docker로 실행해주세요: docker-compose up --build'
        },
        { status: 500 }
      )
    }

    if (error instanceof BackgroundRemovalError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500 }
      )
    }

    const errorMessage = error instanceof Error ? error.message : '처리에 실패했어요'
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    )
  }
}
