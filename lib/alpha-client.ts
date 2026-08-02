"use client"

import { sharpenAlphaChannel } from './alpha'

/** Browser-side wrapper: decodes a PNG blob, sharpens its alpha channel, re-encodes to PNG. */
export async function applyAlphaStrengthToBlob(blob: Blob, strength: number): Promise<Blob> {
  if (strength <= 0) return blob

  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return blob

  ctx.drawImage(bitmap, 0, 0)
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  sharpenAlphaChannel(imageData.data, strength)
  ctx.putImageData(imageData, 0, 0)

  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('이미지 인코딩에 실패했어요'))), 'image/png')
  })
}
