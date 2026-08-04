import { NextRequest, NextResponse } from 'next/server'
import { readFile, mkdir, rm, writeFile, readdir } from 'fs/promises'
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
  applyFrameOffset,
  FFmpegNotFoundError,
  BackgroundRemovalError,
} from '@/lib/ffmpeg'
import type { ProcessingRequest } from '@/lib/types'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const OUTPUT_DIR = process.env.OUTPUT_DIR || '/tmp/output'
const PREVIEW_DIR = process.env.PREVIEW_DIR || '/tmp/preview'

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
    const { videoId, crop, frameSettings, previewId, frameSequence } = body

    // Transparency requires an alpha channel: force PNG whenever background removal is on
    const outputOptions = body.outputOptions.removeBackground
      ? { ...body.outputOptions, imageFormat: 'png' as const }
      : body.outputOptions

    if (!videoId) {
      return NextResponse.json(
        { success: false, error: '비디오가 없어요' },
        { status: 400 }
      )
    }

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

    let framePaths: string[]

    if (previewId && frameSequence && frameSequence.length > 0) {
      // Reuse the already-extracted (and already background-removed) preview
      // frames, in the user's reordered/edited sequence (reordering, deleting,
      // duplicating, and per-item position offsets all reduce to this same
      // array). createSpriteSheet globs its input directory directly rather
      // than honoring an arbitrary framePaths order, so the sequence is
      // materialized into a freshly, sequentially numbered directory first —
      // that keeps both createSpriteSheet and createZipArchive correct
      // regardless of their own internal quirks.
      const previewDir = path.join(PREVIEW_DIR, previewId)
      if (!existsSync(previewDir)) {
        await cleanupTempFiles(tempDir)
        return NextResponse.json(
          { success: false, error: '미리보기를 찾을 수 없어요. 미리보기를 다시 생성해주세요.' },
          { status: 404 }
        )
      }
      const previewFiles = (await readdir(previewDir))
        .filter(f => f.startsWith('frame_') && f.endsWith('.png'))
        .sort()

      const validItems = frameSequence.filter(item => item.frameIndex >= 0 && item.frameIndex < previewFiles.length)
      framePaths = []
      for (let i = 0; i < validItems.length; i++) {
        const item = validItems[i]
        const src = path.join(previewDir, previewFiles[item.frameIndex])
        const dest = path.join(framesDir, `frame_${String(i + 1).padStart(4, '0')}.png`)
        await applyFrameOffset(src, dest, item.offsetX || 0, item.offsetY || 0)
        framePaths.push(dest)
      }
      // The preview's own frames are deliberately left in place (not cleaned up
      // here) — the client keeps showing/editing that same preview after
      // generating, including regenerating again from it later.
    } else {
      const useChromaKey = outputOptions.removeBackground && outputOptions.backgroundRemovalMode === 'chromakey'

      // Extract frames. Chroma key runs right here as part of the ffmpeg filter
      // chain (fast, one pass); the AI path instead post-processes afterward.
      framePaths = await extractFrames(
        metadata.filepath,
        framesDir,
        frameSettings,
        crop || undefined,
        useChromaKey ? outputOptions.chromaKey : undefined
      )

      if (outputOptions.removeBackground && outputOptions.backgroundRemovalMode === 'ai') {
        await removeBackgroundFromFrames(framePaths, outputOptions.backgroundRemovalStrength)
      }
    }

    if (framePaths.length === 0) {
      await cleanupTempFiles(tempDir)
      return NextResponse.json(
        { success: false, error: '추출된 프레임이 없어요. 시간 구간 설정을 확인해주세요.' },
        { status: 400 }
      )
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
