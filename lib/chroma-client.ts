"use client"

import { applyChromaKey } from './chroma'
import type { ChromaKeySettings } from './types'

/** Browser-side wrapper: decodes an image blob, chroma-keys it, re-encodes to PNG. */
export async function applyChromaKeyToBlob(blob: Blob, settings: ChromaKeySettings): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return blob

  ctx.drawImage(bitmap, 0, 0)
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  applyChromaKey(imageData.data, settings)
  ctx.putImageData(imageData, 0, 0)

  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('이미지 인코딩에 실패했어요'))), 'image/png')
  })
}
