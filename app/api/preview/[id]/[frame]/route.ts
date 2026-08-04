import { NextRequest, NextResponse } from 'next/server'
import { readFile, readdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'

const PREVIEW_DIR = process.env.PREVIEW_DIR || '/tmp/preview'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; frame: string }> }
) {
  try {
    const { id, frame } = await params
    const frameIndex = parseInt(frame, 10)
    if (Number.isNaN(frameIndex) || frameIndex < 0) {
      return NextResponse.json({ error: '잘못된 프레임 번호예요' }, { status: 400 })
    }

    const dir = path.join(PREVIEW_DIR, id)
    if (!existsSync(dir)) {
      return NextResponse.json({ error: '미리보기를 찾을 수 없어요' }, { status: 404 })
    }

    // Index by sorted directory listing rather than assuming ffmpeg's exact
    // frame_%04d.png numbering scheme.
    const files = (await readdir(dir))
      .filter(f => f.startsWith('frame_') && f.endsWith('.png'))
      .sort()

    if (frameIndex >= files.length) {
      return NextResponse.json({ error: '프레임을 찾을 수 없어요' }, { status: 404 })
    }

    const filepath = path.join(dir, files[frameIndex])
    const buffer = await readFile(filepath)

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600',
      }
    })
  } catch (error) {
    console.error('Error serving preview frame:', error)
    return NextResponse.json({ error: '프레임을 제공하지 못했어요' }, { status: 500 })
  }
}
