import { NextRequest, NextResponse } from 'next/server'
import { writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { getVideoInfo } from '@/lib/ffmpeg'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100MB

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData()
    const file = formData.get('video') as File | null

    if (!file) {
      return NextResponse.json(
        { success: false, error: '파일이 없어요' },
        { status: 400 }
      )
    }

    // Validate file size
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { success: false, error: '파일이 너무 커요. 최대 100MB까지 업로드할 수 있어요.' },
        { status: 400 }
      )
    }

    // Validate file type
    const validTypes = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-msvideo', 'video/x-matroska']
    if (!validTypes.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: '지원하지 않는 파일 형식이에요. 비디오 파일을 업로드해주세요.' },
        { status: 400 }
      )
    }

    // Create upload directory if it doesn't exist
    if (!existsSync(UPLOAD_DIR)) {
      await mkdir(UPLOAD_DIR, { recursive: true })
    }

    // Generate unique ID for this upload
    const videoId = uuidv4()
    const ext = path.extname(file.name) || '.mp4'
    const filename = `${videoId}${ext}`
    const filepath = path.join(UPLOAD_DIR, filename)

    // Convert file to buffer and save
    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    await writeFile(filepath, buffer)

    // Get video metadata using ffprobe
    let videoInfo = { duration: 0, width: 0, height: 0 }
    try {
      videoInfo = await getVideoInfo(filepath)
    } catch (err) {
      console.error('Failed to get video info:', err)
    }

    // Store metadata (in a real app, this would go to a database)
    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)
    const metadata = {
      id: videoId,
      filename: file.name,
      filepath,
      duration: videoInfo.duration,
      width: videoInfo.width,
      height: videoInfo.height,
      size: file.size,
      uploadedAt: new Date().toISOString()
    }
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2))

    return NextResponse.json({
      success: true,
      videoId,
      videoUrl: `/api/upload/${videoId}`,
      duration: videoInfo.duration,
      width: videoInfo.width,
      height: videoInfo.height
    })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json(
      { success: false, error: '업로드에 실패했어요' },
      { status: 500 }
    )
  }
}
