import { NextRequest, NextResponse } from 'next/server'
import { readFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import {
  extractFrames,
  removeBackgroundFromFrames,
  checkFFmpegInstalled,
  FFmpegNotFoundError,
  BackgroundRemovalError,
} from '@/lib/ffmpeg'
import type { PreviewRequest } from '@/lib/types'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const PREVIEW_DIR = process.env.PREVIEW_DIR || '/tmp/preview'

export async function POST(request: NextRequest) {
  try {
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

    const body: PreviewRequest = await request.json()
    const { videoId, crop, frameSettings, removeBackground, backgroundRemovalMode, backgroundRemovalStrength, chromaKey } = body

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

    const previewId = uuidv4()
    const framesDir = path.join(PREVIEW_DIR, previewId)
    await mkdir(framesDir, { recursive: true })

    const useChromaKey = removeBackground && backgroundRemovalMode === 'chromakey'

    const framePaths = await extractFrames(
      metadata.filepath,
      framesDir,
      frameSettings,
      crop || undefined,
      useChromaKey ? chromaKey : undefined
    )

    if (framePaths.length === 0) {
      return NextResponse.json(
        { success: false, error: '추출된 프레임이 없어요. 시간 구간 설정을 확인해주세요.' },
        { status: 400 }
      )
    }

    if (removeBackground && backgroundRemovalMode === 'ai') {
      await removeBackgroundFromFrames(framePaths, backgroundRemovalStrength)
    }

    return NextResponse.json({
      success: true,
      previewId,
      frameCount: framePaths.length,
      frameUrls: framePaths.map((_, i) => `/api/preview/${previewId}/${i}`),
    })
  } catch (error) {
    console.error('Preview error:', error)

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

    const errorMessage = error instanceof Error ? error.message : '미리보기 생성에 실패했어요'
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    )
  }
}
