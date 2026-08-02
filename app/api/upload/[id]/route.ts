import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: videoId } = await params
    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)

    if (!existsSync(metadataPath)) {
      return NextResponse.json(
        { error: '비디오를 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const metadataContent = await readFile(metadataPath, 'utf-8')
    const metadata = JSON.parse(metadataContent)

    if (!existsSync(metadata.filepath)) {
      return NextResponse.json(
        { error: '비디오 파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const videoBuffer = await readFile(metadata.filepath)

    // Determine content type based on file extension
    const ext = path.extname(metadata.filepath).toLowerCase()
    const contentTypes: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.ogg': 'video/ogg',
      '.mov': 'video/quicktime',
      '.avi': 'video/x-msvideo',
      '.mkv': 'video/x-matroska'
    }
    const contentType = contentTypes[ext] || 'video/mp4'

    return new NextResponse(videoBuffer, {
      headers: {
        'Content-Type': contentType,
        'Content-Length': videoBuffer.length.toString(),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600'
      }
    })
  } catch (error) {
    console.error('Error serving video:', error)
    return NextResponse.json(
      { error: '비디오를 제공하지 못했어요' },
      { status: 500 }
    )
  }
}
