import { NextRequest, NextResponse } from 'next/server'
import { readFile, mkdir, rm } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { trimVideo, checkFFmpegInstalled, FFmpegNotFoundError } from '@/lib/ffmpeg'
import { clampCrop } from '@/lib/crop'
import type { CropArea, TrimVideoFormat } from '@/lib/types'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const TRIM_VIDEO_DIR = process.env.TRIM_VIDEO_DIR || '/tmp/trim-video'

const CONTENT_TYPES: Record<TrimVideoFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  gif: 'image/gif',
}

function isTrimVideoFormat(value: unknown): value is TrimVideoFormat {
  return value === 'mp4' || value === 'webm' || value === 'mov' || value === 'gif'
}

export async function POST(request: NextRequest) {
  let tempDir: string | null = null

  try {
    const ffmpegAvailable = await checkFFmpegInstalled()
    if (!ffmpegAvailable) {
      return NextResponse.json(
        {
          success: false,
          error: '서버에 FFmpeg가 설치되어 있지 않아요. Docker로 실행해주세요: docker-compose up --build',
        },
        { status: 500 }
      )
    }

    const body = await request.json()
    const videoId = typeof body?.videoId === 'string' ? body.videoId : ''
    const startTime = Number(body?.startTime)
    const endTime = Number(body?.endTime)
    const format: TrimVideoFormat = body?.format === undefined ? 'mp4' : body.format

    if (!isTrimVideoFormat(format)) {
      return NextResponse.json(
        { success: false, error: '지원하지 않는 출력 포맷이에요. (mp4, webm, mov, gif)' },
        { status: 400 }
      )
    }

    if (!videoId || !/^[a-zA-Z0-9-]+$/.test(videoId)) {
      return NextResponse.json(
        { success: false, error: '비디오가 없어요' },
        { status: 400 }
      )
    }

    if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime < 0 || endTime <= startTime) {
      return NextResponse.json(
        { success: false, error: '올바른 시작 시간과 종료 시간을 지정해주세요.' },
        { status: 400 }
      )
    }

    const rawCrop = body?.crop
    let crop: CropArea | undefined
    if (rawCrop != null) {
      const x = Math.round(Number(rawCrop.x))
      const y = Math.round(Number(rawCrop.y))
      const width = Math.round(Number(rawCrop.width))
      const height = Math.round(Number(rawCrop.height))
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return NextResponse.json(
          { success: false, error: '올바른 크롭 영역을 지정해주세요.' },
          { status: 400 }
        )
      }
      crop = { x, y, width, height }
    }

    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)
    if (!existsSync(metadataPath)) {
      return NextResponse.json(
        { success: false, error: '비디오를 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const metadata = JSON.parse(await readFile(metadataPath, 'utf-8'))
    const isGif = metadata.sourceFormat === 'gif' || path.extname(metadata.filepath || '').toLowerCase() === '.gif'
    if (isGif) {
      return NextResponse.json(
        { success: false, error: 'GIF 파일은 구간 비디오 다운로드를 지원하지 않아요.' },
        { status: 400 }
      )
    }

    if (!metadata.filepath || !existsSync(metadata.filepath)) {
      return NextResponse.json(
        { success: false, error: '비디오 파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const maxDuration = Number(metadata.duration)
    const clampedEndTime = Number.isFinite(maxDuration) && maxDuration > 0
      ? Math.min(endTime, maxDuration)
      : endTime

    if (clampedEndTime <= startTime) {
      return NextResponse.json(
        { success: false, error: '시작 시간이 영상 길이를 초과했어요.' },
        { status: 400 }
      )
    }

    const clampedCrop = crop && Number.isFinite(Number(metadata.width)) && Number.isFinite(Number(metadata.height)) && metadata.width > 0 && metadata.height > 0
      ? clampCrop(crop, Number(metadata.width), Number(metadata.height))
      : crop

    const id = uuidv4()
    tempDir = path.join(TRIM_VIDEO_DIR, id)
    await mkdir(tempDir, { recursive: true })

    const outputPath = path.join(tempDir, `trimmed.${format}`)
    await trimVideo(metadata.filepath, outputPath, startTime, clampedEndTime, format, clampedCrop)

    const buffer = await readFile(outputPath)
    const filename = `video-${startTime.toFixed(2)}s-${clampedEndTime.toFixed(2)}s.${format}`

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': CONTENT_TYPES[format],
        'Content-Length': buffer.length.toString(),
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    console.error('Video trim error:', error)

    if (error instanceof FFmpegNotFoundError) {
      return NextResponse.json(
        {
          success: false,
          error: '서버에 FFmpeg가 설치되어 있지 않아요. Docker로 실행해주세요: docker-compose up --build',
        },
        { status: 500 }
      )
    }

    const errorMessage = error instanceof Error ? error.message : '비디오 구간 다운로드에 실패했어요'
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    )
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
