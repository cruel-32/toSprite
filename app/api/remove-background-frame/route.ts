import { NextRequest, NextResponse } from 'next/server'
import { writeFile, mkdir, rm, readFile } from 'fs/promises'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import {
  applyChromaKeyToImage,
  removeBackgroundFromFrames,
  checkFFmpegInstalled,
  FFmpegNotFoundError,
  BackgroundRemovalError,
} from '@/lib/ffmpeg'
import type { ChromaKeySettings } from '@/lib/types'

const PREVIEW_FRAME_DIR = process.env.PREVIEW_FRAME_DIR || '/tmp/preview-frame'

/**
 * Runs a single still frame through the *exact* same background-removal code
 * the real generation pipeline uses (ffmpeg chromakey/despill, or the server
 * AI model), instead of the browser-only approximations. This is what makes
 * the "current frame" preview an accurate prediction of the generated
 * output, rather than a separate implementation that can drift from it.
 */
export async function POST(request: NextRequest) {
  let tempDir: string | null = null

  try {
    const formData = await request.formData()
    const file = formData.get('frame')
    const mode = formData.get('mode')

    if (!(file instanceof Blob) || (mode !== 'ai' && mode !== 'chromakey')) {
      return NextResponse.json(
        { success: false, error: '잘못된 요청이에요' },
        { status: 400 }
      )
    }

    if (mode === 'chromakey') {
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
    }

    const id = uuidv4()
    tempDir = path.join(PREVIEW_FRAME_DIR, id)
    await mkdir(tempDir, { recursive: true })

    const srcPath = path.join(tempDir, 'source.png')
    await writeFile(srcPath, Buffer.from(await file.arrayBuffer()))

    let resultPath: string
    if (mode === 'chromakey') {
      const chromaKeyRaw = formData.get('chromaKey')
      if (typeof chromaKeyRaw !== 'string') {
        return NextResponse.json(
          { success: false, error: '크로마키 설정이 없어요' },
          { status: 400 }
        )
      }
      const chromaKey: ChromaKeySettings = JSON.parse(chromaKeyRaw)
      resultPath = path.join(tempDir, 'result.png')
      await applyChromaKeyToImage(srcPath, resultPath, chromaKey)
    } else {
      const strengthRaw = formData.get('strength')
      const strength = typeof strengthRaw === 'string' ? Number(strengthRaw) || 0 : 0
      // Overwrites srcPath in place with the background-removed result.
      await removeBackgroundFromFrames([srcPath], strength)
      resultPath = srcPath
    }

    const buffer = await readFile(resultPath)
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    })
  } catch (error) {
    console.error('Frame background removal error:', error)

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

    const errorMessage = error instanceof Error ? error.message : '배경 제거에 실패했어요'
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
