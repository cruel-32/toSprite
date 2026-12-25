import { NextRequest, NextResponse } from 'next/server'
import { writeFile, mkdir, rm } from 'fs/promises'
import { createWriteStream, existsSync } from 'fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { getVideoInfo, createGifPlayback } from '@/lib/ffmpeg'
import { isTimelineFile, TIMELINE_EXTENSIONS } from '@/lib/media-formats'
import { getCurrentOperator } from '@/lib/auth'
import { formatFileSize, MAX_FILE_SIZE as DEFAULT_MAX_FILE_SIZE } from '@/lib/utils'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'

export async function POST(request: NextRequest) {
  const createdFiles: string[] = []
  try {
    const formData = await request.formData()
    const file = formData.get('video')

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: '파일이 없어요' },
        { status: 400 }
      )
    }

    const operator = getCurrentOperator(request)
    const maxFileSize = Number(process.env.MAX_FILE_SIZE) || DEFAULT_MAX_FILE_SIZE

    // Validate file size (operators have no upload size limit)
    if (!operator && file.size > maxFileSize) {
      return NextResponse.json(
        { success: false, error: `파일이 너무 커요. 최대 ${formatFileSize(maxFileSize)}까지 업로드할 수 있어요.` },
        { status: 400 }
      )
    }

    // Validate file type
    if (!isTimelineFile(file.name, file.type)) {
      return NextResponse.json(
        { success: false, error: '지원하지 않는 파일 형식이에요. 동영상 또는 GIF 파일을 업로드해주세요.' },
        { status: 400 }
      )
    }

    // Create upload directory if it doesn't exist
    if (!existsSync(UPLOAD_DIR)) {
      await mkdir(UPLOAD_DIR, { recursive: true })
    }

    // Generate unique ID for this upload
    const videoId = uuidv4()
    const candidate = path.extname(file.name).toLowerCase()
    const ext = file.type === 'image/gif' ? '.gif' : TIMELINE_EXTENSIONS.includes(candidate) ? candidate : '.mp4'
    const filename = `${videoId}${ext}`
    const filepath = path.join(UPLOAD_DIR, filename)

    // Stream file to disk so large operator uploads do not exhaust memory
    createdFiles.push(filepath)
    await pipeline(
      Readable.fromWeb(file.stream() as unknown as NodeReadableStream),
      createWriteStream(filepath)
    )

    // Get video metadata using ffprobe
    const videoInfo = await getVideoInfo(filepath)
    if (!Number.isFinite(videoInfo.duration) || videoInfo.duration <= 0 || !videoInfo.width || !videoInfo.height) throw new Error('재생 가능한 동영상 또는 GIF가 아니에요.')
    let playbackPath: string | undefined
    if (ext === '.gif') {
      playbackPath = path.join(UPLOAD_DIR, `${videoId}.playback.webm`)
      createdFiles.push(playbackPath)
      await createGifPlayback(filepath, playbackPath)
    }

    // Store metadata (in a real app, this would go to a database)
    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)
    const metadata = {
      id: videoId,
      filename: file.name,
      filepath,
      playbackPath,
      sourceFormat: ext === '.gif' ? 'gif' : 'video',
      duration: videoInfo.duration,
      width: videoInfo.width,
      height: videoInfo.height,
      size: file.size,
      uploadedAt: new Date().toISOString()
    }
    createdFiles.push(metadataPath)
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2))

    return NextResponse.json({
      success: true,
      videoId,
      videoUrl: `/api/upload/${videoId}`,
      sourceFormat: metadata.sourceFormat,
      duration: videoInfo.duration,
      width: videoInfo.width,
      height: videoInfo.height
    })
  } catch (error) {
    await Promise.all(createdFiles.map(file => rm(file, { force: true }).catch(() => {})))
    console.error('Upload error:', error)
    return NextResponse.json(
      { success: false, error: '업로드에 실패했어요' },
      { status: 500 }
    )
  }
}
