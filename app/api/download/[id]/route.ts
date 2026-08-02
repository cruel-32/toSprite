import { NextRequest, NextResponse } from 'next/server'
import { readFile } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'

const OUTPUT_DIR = process.env.OUTPUT_DIR || '/tmp/output'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: downloadId } = await params
    const metadataPath = path.join(OUTPUT_DIR, `${downloadId}.json`)

    if (!existsSync(metadataPath)) {
      return NextResponse.json(
        { error: '다운로드할 파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const metadataContent = await readFile(metadataPath, 'utf-8')
    const metadata = JSON.parse(metadataContent)

    if (!existsSync(metadata.filepath)) {
      return NextResponse.json(
        { error: '파일을 찾을 수 없어요' },
        { status: 404 }
      )
    }

    const fileBuffer = await readFile(metadata.filepath)

    // Determine content type
    const ext = path.extname(metadata.filename).toLowerCase()
    const contentTypes: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.zip': 'application/zip'
    }
    const contentType = contentTypes[ext] || 'application/octet-stream'

    // Generate a more descriptive filename
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const downloadFilename = metadata.format === 'sprite'
      ? `sprite-${timestamp}${ext}`
      : `frames-${timestamp}.zip`

    return new NextResponse(fileBuffer, {
      headers: {
        'Content-Type': contentType,
        'Content-Length': fileBuffer.length.toString(),
        'Content-Disposition': `attachment; filename="${downloadFilename}"`,
        'Cache-Control': 'private, max-age=3600'
      }
    })
  } catch (error) {
    console.error('Error serving download:', error)
    return NextResponse.json(
      { error: '다운로드 파일을 제공하지 못했어요' },
      { status: 500 }
    )
  }
}
