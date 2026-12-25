import { NextRequest, NextResponse } from 'next/server'
import { readFile, stat } from 'fs/promises'
import { createReadStream, existsSync } from 'fs'
import { Readable } from 'node:stream'
import path from 'path'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'

function resolveSourceFormat(metadata: { sourceFormat?: string; filepath?: string }): 'video' | 'gif' {
  if (metadata.sourceFormat === 'gif' || metadata.sourceFormat === 'video') {
    return metadata.sourceFormat
  }
  return path.extname(metadata.filepath || '').toLowerCase() === '.gif' ? 'gif' : 'video'
}

export async function HEAD(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: videoId } = await params
    const metadataPath = path.join(UPLOAD_DIR, `${videoId}.json`)

    if (!existsSync(metadataPath)) {
      return new NextResponse(null, { status: 404 })
    }

    const metadata = JSON.parse(await readFile(metadataPath, 'utf-8'))
    const playbackPath = metadata.playbackPath || metadata.filepath
    if (!existsSync(playbackPath)) {
      return new NextResponse(null, { status: 404 })
    }

    return new NextResponse(null, {
      status: 200,
      headers: {
        'X-Source-Format': resolveSourceFormat(metadata),
        'Cache-Control': 'public, max-age=3600',
      },
    })
  } catch (error) {
    console.error('Error serving video metadata:', error)
    return new NextResponse(null, { status: 500 })
  }
}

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

    const playbackPath = metadata.playbackPath || metadata.filepath
    if (!existsSync(playbackPath)) {
      return NextResponse.json(
        { error: '비디오 파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const fileStat = await stat(playbackPath)
    const fileSize = fileStat.size

    // Determine content type based on file extension
    const ext = path.extname(playbackPath).toLowerCase()
    const contentTypes: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.ogg': 'video/ogg',
      '.mov': 'video/quicktime',
      '.avi': 'video/x-msvideo',
      '.mkv': 'video/x-matroska'
    }
    const contentType = contentTypes[ext] || 'video/mp4'

    const headers: Record<string, string> = {
        'Content-Type': contentType,
        'Content-Length': fileSize.toString(),
        'Accept-Ranges': 'bytes',
        'X-Source-Format': resolveSourceFormat(metadata),
        'Cache-Control': 'public, max-age=3600'
    }
    const range = request.headers.get('range')
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      const start = match?.[1] ? Number(match[1]) : match?.[2] ? Math.max(0, fileSize - Number(match[2])) : NaN
      const end = match?.[1] && match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= fileSize) {
        return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${fileSize}` } })
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${fileSize}`
      headers['Content-Length'] = String(end - start + 1)
      const stream = Readable.toWeb(createReadStream(playbackPath, { start, end })) as ReadableStream
      return new NextResponse(stream, { status: 206, headers })
    }
    const stream = Readable.toWeb(createReadStream(playbackPath)) as ReadableStream
    return new NextResponse(stream, { headers })
  } catch (error) {
    console.error('Error serving video:', error)
    return NextResponse.json(
      { error: '비디오를 제공하지 못했어요' },
      { status: 500 }
    )
  }
}
