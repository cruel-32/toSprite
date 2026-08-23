"use client"

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { zipSync } from 'fflate'
import {
  Upload, Image as ImageIcon, X, Loader2, Scissors, Boxes, Download, Wand2, Pencil,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'
import { ObjectEditorModal, type ObjectEditResult } from '@/components/object-editor-modal'
import { formatFileSize, MAX_IMAGE_FILE_SIZE } from '@/lib/utils'
import { findContentBounds, hasTransparency, splitIntoObjects, type ObjectBounds } from '@/lib/objectSplit'
import type { ChromaKeySettings } from '@/lib/types'

type BgRemovalMode = 'ai' | 'chromakey'

interface DetectedObject {
  id: string
  bounds: ObjectBounds
  selected: boolean
  thumbnailUrl: string
}

const COLOR_PRESETS: { label: string; value: string }[] = [
  { label: '초록', value: '#00FF00' },
  { label: '파랑', value: '#0000FF' },
]

export function PngObjectSplitter() {
  const [isDragging, setIsDragging] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileSize, setFileSize] = useState<number | null>(null)
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null)
  const [imageHasTransparency, setImageHasTransparency] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [bgRemovalOpen, setBgRemovalOpen] = useState(false)
  const [bgRemovalMode, setBgRemovalMode] = useState<BgRemovalMode>('ai')
  const [bgRemovalStrength, setBgRemovalStrength] = useState(30)
  const [chromaKey, setChromaKey] = useState<ChromaKeySettings>({ color: '#00FF00', similarity: 0.20, blend: 0.08 })
  const [bgRemovalLoading, setBgRemovalLoading] = useState(false)
  const [bgRemovalApplied, setBgRemovalApplied] = useState(false)

  const [trimming, setTrimming] = useState(false)
  const [trimmed, setTrimmed] = useState(false)

  const [gapTolerance, setGapTolerance] = useState(3)
  // 0-100%, mapped to the 0-255 alpha scale. Defaults well above the trim
  // threshold because splitting needs to reject anti-aliased seams between
  // close-but-separate elements (see lib/objectSplit.ts) instead of just
  // detecting any non-zero content like trim does.
  const [alphaThresholdPct, setAlphaThresholdPct] = useState(50)
  const [splitting, setSplitting] = useState(false)
  const [objects, setObjects] = useState<DetectedObject[]>([])
  const [zipping, setZipping] = useState(false)

  // The offscreen buffer canvas is the single source of truth for the
  // current pixels (upload -> bg removal -> trim all mutate it in place).
  // The visible preview/overlay canvases just mirror its size and content;
  // keeping them separate means processing never depends on the preview
  // actually being mounted.
  const bufferCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)

  const getBufferCanvas = useCallback((): HTMLCanvasElement => {
    if (!bufferCanvasRef.current) bufferCanvasRef.current = document.createElement('canvas')
    return bufferCanvasRef.current
  }, [])

  const refreshTransparencyCheck = useCallback((): boolean => {
    const buffer = getBufferCanvas()
    const ctx = buffer.getContext('2d')
    if (!ctx || buffer.width === 0) {
      setImageHasTransparency(null)
      return false
    }
    const transparent = hasTransparency(ctx.getImageData(0, 0, buffer.width, buffer.height))
    setImageHasTransparency(transparent)
    return transparent
  }, [getBufferCanvas])

  const syncPreview = useCallback(() => {
    const buffer = getBufferCanvas()
    const preview = previewCanvasRef.current
    const overlay = overlayCanvasRef.current
    if (!preview) return
    preview.width = buffer.width
    preview.height = buffer.height
    const ctx = preview.getContext('2d')
    ctx?.clearRect(0, 0, preview.width, preview.height)
    if (buffer.width > 0) ctx?.drawImage(buffer, 0, 0)
    if (overlay) {
      overlay.width = buffer.width
      overlay.height = buffer.height
    }
  }, [getBufferCanvas])

  // Runs after imageSize changes, i.e. after every buffer mutation - by then
  // the preview canvas is guaranteed to be mounted (imageSize going from
  // null to non-null is what first renders it).
  useEffect(() => {
    if (imageSize) syncPreview()
  }, [imageSize, syncPreview])

  // Redraws the bounding-box overlay whenever detected objects or their
  // selection state change.
  useEffect(() => {
    const overlay = overlayCanvasRef.current
    if (!overlay || overlay.width === 0) return
    const ctx = overlay.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, overlay.width, overlay.height)
    const lineWidth = Math.max(1, Math.round(Math.max(overlay.width, overlay.height) / 400))
    objects.forEach((obj, i) => {
      ctx.strokeStyle = obj.selected ? '#22c55e' : '#94a3b8'
      ctx.lineWidth = lineWidth
      const { x, y, width, height } = obj.bounds
      ctx.strokeRect(x + lineWidth / 2, y + lineWidth / 2, width - lineWidth, height - lineWidth)
      ctx.fillStyle = obj.selected ? '#22c55e' : '#94a3b8'
      ctx.font = `${Math.max(10, lineWidth * 6)}px sans-serif`
      ctx.fillText(String(i + 1), x + lineWidth * 2, y + lineWidth * 2 + 10)
    })
  }, [objects])

  const resetDerivedState = () => {
    setBgRemovalApplied(false)
    setTrimmed(false)
    setObjects([])
    setError(null)
  }

  const loadFile = useCallback(async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('이미지 파일만 업로드할 수 있어요')
      return
    }
    if (file.size > MAX_IMAGE_FILE_SIZE) {
      setError(`파일 크기는 ${formatFileSize(MAX_IMAGE_FILE_SIZE)} 이하여야 해요`)
      return
    }

    try {
      const bitmap = await createImageBitmap(file)
      const buffer = getBufferCanvas()
      buffer.width = bitmap.width
      buffer.height = bitmap.height
      const ctx = buffer.getContext('2d')
      ctx?.drawImage(bitmap, 0, 0)
      bitmap.close()

      setFileName(file.name)
      setFileSize(file.size)
      resetDerivedState()
      setImageSize({ width: buffer.width, height: buffer.height })

      // Formats without an alpha channel (JPEG, etc.) always decode fully
      // opaque, so background removal isn't optional for them - open that
      // section by default instead of leaving the user to find it.
      const transparent = refreshTransparencyCheck()
      if (!transparent) setBgRemovalOpen(true)
    } catch {
      setError('이미지를 불러오지 못했어요. 지원하지 않는 형식일 수 있어요.')
    }
  }, [getBufferCanvas, refreshTransparencyCheck])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])
  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) loadFile(file)
  }, [loadFile])
  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) loadFile(file)
  }, [loadFile])

  const handleRemoveFile = () => {
    const buffer = getBufferCanvas()
    buffer.width = 0
    buffer.height = 0
    setFileName(null)
    setFileSize(null)
    setImageSize(null)
    setImageHasTransparency(null)
    setBgRemovalOpen(false)
    resetDerivedState()
  }

  const handleChromaKeyPatch = (patch: Partial<ChromaKeySettings>) => {
    setChromaKey(prev => ({ ...prev, ...patch }))
  }

  const handleApplyBackgroundRemoval = useCallback(async () => {
    const buffer = getBufferCanvas()
    if (buffer.width === 0) return

    setBgRemovalLoading(true)
    setError(null)

    try {
      const sourceBlob: Blob = await new Promise((resolve, reject) => {
        buffer.toBlob(b => (b ? resolve(b) : reject(new Error('이미지 변환에 실패했어요'))), 'image/png')
      })

      const formData = new FormData()
      formData.append('frame', sourceBlob, 'frame.png')
      formData.append('mode', bgRemovalMode)
      if (bgRemovalMode === 'chromakey') {
        formData.append('chromaKey', JSON.stringify(chromaKey))
      } else {
        formData.append('strength', String(bgRemovalStrength))
      }

      const response = await fetch('/api/remove-background-frame', { method: 'POST', body: formData })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || '배경 제거에 실패했어요')
      }

      const resultBlob = await response.blob()
      const bitmap = await createImageBitmap(resultBlob)
      buffer.width = bitmap.width
      buffer.height = bitmap.height
      const ctx = buffer.getContext('2d')
      ctx?.drawImage(bitmap, 0, 0)
      bitmap.close()

      setBgRemovalApplied(true)
      setTrimmed(false)
      setObjects([])
      setImageSize({ width: buffer.width, height: buffer.height })
      refreshTransparencyCheck()
    } catch (err) {
      setError(err instanceof Error ? err.message : '배경 제거에 실패했어요')
    } finally {
      setBgRemovalLoading(false)
    }
  }, [getBufferCanvas, bgRemovalMode, bgRemovalStrength, chromaKey, refreshTransparencyCheck])

  const handleTrim = useCallback(() => {
    const buffer = getBufferCanvas()
    const ctx = buffer.getContext('2d')
    if (!ctx || buffer.width === 0) return

    setTrimming(true)
    setError(null)

    try {
      const imageData = ctx.getImageData(0, 0, buffer.width, buffer.height)
      const bounds = findContentBounds(imageData)
      if (!bounds) {
        setError('잘라낼 불투명 영역을 찾지 못했어요. 이미지가 완전히 투명한 것 같아요.')
        return
      }

      if (bounds.x !== 0 || bounds.y !== 0 || bounds.width !== buffer.width || bounds.height !== buffer.height) {
        const cropped = ctx.getImageData(bounds.x, bounds.y, bounds.width, bounds.height)
        buffer.width = bounds.width
        buffer.height = bounds.height
        ctx.putImageData(cropped, 0, 0)
        setImageSize({ width: buffer.width, height: buffer.height })
      }

      setTrimmed(true)
      setObjects([])
    } finally {
      setTrimming(false)
    }
  }, [getBufferCanvas])

  const handleSplit = useCallback(() => {
    const buffer = getBufferCanvas()
    const ctx = buffer.getContext('2d')
    if (!ctx || buffer.width === 0) return

    setSplitting(true)
    setError(null)

    try {
      const imageData = ctx.getImageData(0, 0, buffer.width, buffer.height)
      const detected = splitIntoObjects(imageData, {
        gapTolerance,
        // Clamp below 255: alpha is never > 255, so a raw 100% setting would
        // match nothing at all and silently produce zero objects.
        alphaThreshold: Math.min(254, Math.round((alphaThresholdPct / 100) * 255)),
      })

      if (detected.length === 0) {
        setObjects([])
        setError('분리할 오브젝트를 찾지 못했어요.')
        return
      }

      const next: DetectedObject[] = detected.map((bounds, i) => {
        const thumb = document.createElement('canvas')
        thumb.width = bounds.width
        thumb.height = bounds.height
        thumb.getContext('2d')?.drawImage(
          buffer,
          bounds.x, bounds.y, bounds.width, bounds.height,
          0, 0, bounds.width, bounds.height
        )
        return {
          id: `obj-${i}-${bounds.x}-${bounds.y}`,
          bounds,
          selected: true,
          thumbnailUrl: thumb.toDataURL('image/png'),
        }
      })
      setObjects(next)
    } finally {
      setSplitting(false)
    }
  }, [getBufferCanvas, gapTolerance, alphaThresholdPct])

  // Re-tightens one detected object's own bounding box to its actual visible
  // content (same idea as the whole-image trim in step 2, just scoped to a
  // single already-split object). Useful when a box came out looser than
  // its content - e.g. from the default 1px padding, or from grouping under
  // gapTolerance - independent of whatever alpha threshold was used to
  // detect the objects in the first place.
  const trimObjectBounds = useCallback((obj: DetectedObject): DetectedObject => {
    const buffer = getBufferCanvas()
    const crop = document.createElement('canvas')
    crop.width = obj.bounds.width
    crop.height = obj.bounds.height
    const cctx = crop.getContext('2d')
    if (!cctx) return obj
    cctx.drawImage(
      buffer,
      obj.bounds.x, obj.bounds.y, obj.bounds.width, obj.bounds.height,
      0, 0, obj.bounds.width, obj.bounds.height
    )

    const local = findContentBounds(cctx.getImageData(0, 0, crop.width, crop.height))
    if (!local) return obj
    if (local.x === 0 && local.y === 0 && local.width === obj.bounds.width && local.height === obj.bounds.height) {
      return obj
    }

    const bounds: ObjectBounds = {
      x: obj.bounds.x + local.x,
      y: obj.bounds.y + local.y,
      width: local.width,
      height: local.height,
    }
    const thumb = document.createElement('canvas')
    thumb.width = bounds.width
    thumb.height = bounds.height
    thumb.getContext('2d')?.drawImage(
      buffer,
      bounds.x, bounds.y, bounds.width, bounds.height,
      0, 0, bounds.width, bounds.height
    )
    return { ...obj, bounds, thumbnailUrl: thumb.toDataURL('image/png') }
  }, [getBufferCanvas])

  const handleTrimAllObjects = useCallback(() => {
    setObjects(prev => prev.map(trimObjectBounds))
  }, [trimObjectBounds])

  // Individual per-object editing: an eraser (for objects whose rectangular
  // crop bled into a neighboring object) plus the same margin-trim used
  // elsewhere, scoped to just this object's canvas.
  const [editorSource, setEditorSource] = useState<{ obj: DetectedObject; canvas: HTMLCanvasElement } | null>(null)

  const handleOpenEditor = useCallback((obj: DetectedObject) => {
    const buffer = getBufferCanvas()
    const canvas = document.createElement('canvas')
    canvas.width = obj.bounds.width
    canvas.height = obj.bounds.height
    canvas.getContext('2d')?.drawImage(
      buffer,
      obj.bounds.x, obj.bounds.y, obj.bounds.width, obj.bounds.height,
      0, 0, obj.bounds.width, obj.bounds.height
    )
    setEditorSource({ obj, canvas })
  }, [getBufferCanvas])

  // Commits the editor's result back into the shared buffer canvas so later
  // downloads/zips (which always re-crop from the buffer, not the thumbnail)
  // reflect the edit, then re-derives this object's bounds and thumbnail.
  const handleApplyObjectEdit = useCallback((obj: DetectedObject, result: ObjectEditResult) => {
    const buffer = getBufferCanvas()
    const bctx = buffer.getContext('2d')
    if (!bctx) return

    // Clear the whole original footprint first: the edited canvas may be
    // smaller (trimmed) or have holes (erased), so redrawing it alone could
    // leave stale original pixels around/inside it.
    bctx.clearRect(obj.bounds.x, obj.bounds.y, obj.bounds.width, obj.bounds.height)

    const { canvas, offsetX, offsetY } = result
    const resultCtx = canvas.width > 0 && canvas.height > 0 ? canvas.getContext('2d') : null
    const contentBounds = resultCtx
      ? findContentBounds(resultCtx.getImageData(0, 0, canvas.width, canvas.height))
      : null

    if (!contentBounds) {
      // Erased down to nothing - drop the object rather than keep an empty one.
      setObjects(prev => prev.filter(o => o.id !== obj.id))
    } else {
      const newBounds: ObjectBounds = {
        x: obj.bounds.x + offsetX,
        y: obj.bounds.y + offsetY,
        width: canvas.width,
        height: canvas.height,
      }
      bctx.drawImage(canvas, newBounds.x, newBounds.y)

      const thumb = document.createElement('canvas')
      thumb.width = newBounds.width
      thumb.height = newBounds.height
      thumb.getContext('2d')?.drawImage(canvas, 0, 0)

      setObjects(prev => prev.map(o => (o.id === obj.id ? { ...o, bounds: newBounds, thumbnailUrl: thumb.toDataURL('image/png') } : o)))
    }

    syncPreview()
    refreshTransparencyCheck()
    setEditorSource(null)
  }, [getBufferCanvas, syncPreview, refreshTransparencyCheck])

  const toggleObject = (id: string) => {
    setObjects(prev => prev.map(o => (o.id === id ? { ...o, selected: !o.selected } : o)))
  }
  const selectAll = (selected: boolean) => {
    setObjects(prev => prev.map(o => ({ ...o, selected })))
  }

  const baseName = (fileName || 'image').replace(/\.(png|jpe?g|webp|gif|bmp|avif)$/i, '')

  const cropToBlob = useCallback((bounds: ObjectBounds): Promise<Blob> => {
    const buffer = getBufferCanvas()
    const c = document.createElement('canvas')
    c.width = bounds.width
    c.height = bounds.height
    c.getContext('2d')?.drawImage(
      buffer,
      bounds.x, bounds.y, bounds.width, bounds.height,
      0, 0, bounds.width, bounds.height
    )
    return new Promise((resolve, reject) => {
      c.toBlob(b => (b ? resolve(b) : reject(new Error('이미지 생성에 실패했어요'))), 'image/png')
    })
  }, [getBufferCanvas])

  const handleDownloadOne = useCallback(async (obj: DetectedObject, index: number) => {
    try {
      const blob = await cropToBlob(obj.bounds)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${baseName}-object-${index + 1}.png`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : '다운로드에 실패했어요')
    }
  }, [cropToBlob, baseName])

  const selectedObjects = objects.filter(o => o.selected)

  const handleDownloadZip = useCallback(async () => {
    if (selectedObjects.length === 0) return

    setZipping(true)
    setError(null)

    try {
      const files: Record<string, Uint8Array> = {}
      for (let i = 0; i < selectedObjects.length; i++) {
        const blob = await cropToBlob(selectedObjects[i].bounds)
        files[`${baseName}-object-${i + 1}.png`] = new Uint8Array(await blob.arrayBuffer())
      }
      const zipped = zipSync(files)
      const zipBlob = new Blob([zipped], { type: 'application/zip' })
      const url = URL.createObjectURL(zipBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${baseName}-objects.zip`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ZIP 생성에 실패했어요')
    } finally {
      setZipping(false)
    }
  }, [selectedObjects, cropToBlob, baseName])

  return (
    <>
    <Card className="w-full max-w-3xl mx-auto">
      <CardContent className="p-6">
        {!fileName ? (
          <div
            className={`
              border-2 border-dashed rounded-lg p-12 text-center cursor-pointer
              transition-colors duration-200
              ${isDragging
                ? 'border-primary bg-primary/5'
                : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50'
              }
            `}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => document.getElementById('png-file-input')?.click()}
          >
            <input
              id="png-file-input"
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileSelect}
            />
            <Upload className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <p className="text-lg font-medium mb-2">
              이미지를 여기로 드래그해서 놓아주세요
            </p>
            <p className="text-sm text-muted-foreground mb-4">
              또는 클릭해서 파일 선택
            </p>
            <p className="text-xs text-muted-foreground">
              PNG, JPG, WebP 등 지원 · 배경이 불투명해도 지워서 PNG로 받을 수 있어요 (최대 {formatFileSize(MAX_IMAGE_FILE_SIZE)})
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center gap-4 p-4 bg-muted rounded-lg">
              <ImageIcon className="w-10 h-10 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{fileName}</p>
                <p className="text-sm text-muted-foreground">
                  {imageSize && `${imageSize.width} × ${imageSize.height}px`}
                  {fileSize && ` · ${formatFileSize(fileSize)}`}
                </p>
              </div>
              <Button variant="ghost" size="icon" onClick={handleRemoveFile}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}

            <div className="rounded-md border overflow-auto bg-transparency-grid" style={{ maxHeight: '45vh' }}>
              <div style={{ position: 'relative' }}>
                <canvas ref={previewCanvasRef} />
                <canvas
                  ref={overlayCanvasRef}
                  style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
                />
              </div>
            </div>

            {/* Step 1: optional background removal */}
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medium text-sm">1. 배경 제거 {imageHasTransparency === false ? '(필요)' : '(선택)'}</h3>
                <Button variant={bgRemovalOpen ? "default" : "outline"} size="sm" onClick={() => setBgRemovalOpen(v => !v)}>
                  {bgRemovalOpen ? "접기" : "펼치기"}
                </Button>
              </div>

              {bgRemovalOpen && (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    {imageHasTransparency === false
                      ? '이 이미지는 투명한 배경이 없어요 (JPG 등). 여백 잘라내기와 오브젝트 분리를 쓰려면 먼저 배경을 지워주세요.'
                      : '이미 배경이 투명한 이미지라면 이 단계는 건너뛰고 바로 여백 잘라내기로 넘어가세요.'}
                  </p>

                  <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
                    <button
                      className={`flex-1 text-sm py-1.5 rounded-md transition-colors ${bgRemovalMode === 'ai' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
                      onClick={() => setBgRemovalMode('ai')}
                    >
                      AI (배경 무관)
                    </button>
                    <button
                      className={`flex-1 text-sm py-1.5 rounded-md transition-colors ${bgRemovalMode === 'chromakey' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
                      onClick={() => setBgRemovalMode('chromakey')}
                    >
                      크로마키
                    </button>
                  </div>

                  {bgRemovalMode === 'ai' ? (
                    <div className="space-y-2">
                      <div className="flex justify-between">
                        <Label>제거 강도</Label>
                        <span className="text-sm font-medium">{bgRemovalStrength}%</span>
                      </div>
                      <Slider
                        value={[bgRemovalStrength]}
                        min={0}
                        max={100}
                        step={5}
                        onValueChange={([value]) => setBgRemovalStrength(value)}
                      />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="space-y-2">
                        <Label>키 색상</Label>
                        <div className="flex items-center gap-2">
                          {COLOR_PRESETS.map(preset => (
                            <button
                              key={preset.value}
                              className={`px-3 py-1.5 text-xs rounded-md border ${chromaKey.color.toUpperCase() === preset.value ? 'border-primary ring-1 ring-primary' : 'border-input'}`}
                              onClick={() => handleChromaKeyPatch({ color: preset.value })}
                            >
                              <span
                                className="inline-block w-3 h-3 rounded-full mr-1.5 align-middle border"
                                style={{ backgroundColor: preset.value }}
                              />
                              {preset.label}
                            </button>
                          ))}
                          <input
                            type="color"
                            value={chromaKey.color}
                            onChange={e => handleChromaKeyPatch({ color: e.target.value })}
                            className="h-8 w-10 rounded border border-input cursor-pointer bg-background"
                            title="직접 색상 선택"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between">
                          <Label>유사도 (Similarity)</Label>
                          <DebouncedNumberInput
                            className="w-16 h-7 text-right"
                            value={Math.round(chromaKey.similarity * 100)}
                            min={1}
                            max={100}
                            step={1}
                            onCommit={value => handleChromaKeyPatch({ similarity: value / 100 })}
                          />
                        </div>
                        <Slider
                          value={[Math.round(chromaKey.similarity * 100)]}
                          min={1}
                          max={100}
                          step={1}
                          onValueChange={([value]) => handleChromaKeyPatch({ similarity: value / 100 })}
                        />
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between">
                          <Label>경계 부드러움</Label>
                          <DebouncedNumberInput
                            className="w-16 h-7 text-right"
                            value={Math.round(chromaKey.blend * 100)}
                            min={0}
                            max={100}
                            step={1}
                            onCommit={value => handleChromaKeyPatch({ blend: value / 100 })}
                          />
                        </div>
                        <Slider
                          value={[Math.round(chromaKey.blend * 100)]}
                          min={0}
                          max={100}
                          step={1}
                          onValueChange={([value]) => handleChromaKeyPatch({ blend: value / 100 })}
                        />
                      </div>
                    </div>
                  )}

                  <Button variant="outline" size="sm" onClick={handleApplyBackgroundRemoval} disabled={bgRemovalLoading}>
                    {bgRemovalLoading ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4 mr-2" />
                    )}
                    {bgRemovalLoading ? '처리 중...' : '배경 제거 적용'}
                  </Button>

                  {bgRemovalApplied && (
                    <p className="text-xs text-green-600 dark:text-green-400">배경 제거를 적용했어요.</p>
                  )}
                </div>
              )}
            </div>

            {/* Step 2: trim */}
            <div className="space-y-2 border-t pt-4">
              <h3 className="font-medium text-sm">2. 여백 잘라내기</h3>
              <p className="text-xs text-muted-foreground">
                {imageHasTransparency === false
                  ? '아직 투명한 부분이 없어요. 1단계에서 배경을 먼저 지워주세요.'
                  : '이미지 가장자리의 투명한 여백을 잘라내요.'}
              </p>
              <Button variant="outline" size="sm" onClick={handleTrim} disabled={trimming}>
                {trimming ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Scissors className="w-4 h-4 mr-2" />
                )}
                {trimming ? '자르는 중...' : '여백 잘라내기'}
              </Button>
              {trimmed && (
                <p className="text-xs text-green-600 dark:text-green-400">
                  여백을 잘라냈어요 ({imageSize?.width} × {imageSize?.height}px).
                </p>
              )}
            </div>

            {/* Step 3: split into objects */}
            <div className="space-y-3 border-t pt-4">
              <h3 className="font-medium text-sm">3. 오브젝트 분리</h3>
              <p className="text-xs text-muted-foreground">
                떨어져 있는 오브젝트를 자동으로 감지해서 원하는 것만 골라 받을 수 있어요.
              </p>

              <div className="space-y-2">
                <div className="flex justify-between">
                  <Label>불투명도 임계값</Label>
                  <span className="text-sm font-medium">{alphaThresholdPct}%</span>
                </div>
                <Slider
                  value={[alphaThresholdPct]}
                  min={1}
                  max={100}
                  step={1}
                  onValueChange={([value]) => setAlphaThresholdPct(value)}
                />
                <p className="text-xs text-muted-foreground">
                  이 값보다 불투명한 픽셀만 오브젝트로 인식해요. 값을 낮추면 서로 떨어져 보이는 오브젝트가 자꾸 하나로 합쳐질 수 있어요 —
                  가장자리의 흐릿한 번짐(안티에일리어싱) 때문에 완전히 투명하지 않은 픽셀이 다리처럼 이어주기 때문이에요. 그럴 땐 값을 높여보세요.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between">
                  <Label>인접 허용 거리</Label>
                  <span className="text-sm font-medium">{gapTolerance}px</span>
                </div>
                <Slider
                  value={[gapTolerance]}
                  min={0}
                  max={15}
                  step={1}
                  onValueChange={([value]) => setGapTolerance(value)}
                />
                <p className="text-xs text-muted-foreground">
                  값을 높이면 가까운 조각들을 하나의 오브젝트로 묶어요. 한 오브젝트가 여러 개로 쪼개져 보이면 값을 높여보세요.
                </p>
              </div>

              <Button variant="outline" size="sm" onClick={handleSplit} disabled={splitting}>
                {splitting ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Boxes className="w-4 h-4 mr-2" />
                )}
                {splitting ? '분석 중...' : '오브젝트 분리'}
              </Button>

              {objects.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <p className="text-sm text-muted-foreground">
                      {objects.length}개 발견 · {selectedObjects.length}개 선택됨
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      <Button variant="outline" size="sm" onClick={handleTrimAllObjects} title="각 오브젝트의 여백을 개별적으로 잘라내요">
                        <Scissors className="w-3.5 h-3.5 mr-1" />
                        전체 트림
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => selectAll(true)}>전체 선택</Button>
                      <Button variant="outline" size="sm" onClick={() => selectAll(false)}>전체 해제</Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {objects.map((obj, i) => (
                      <div
                        key={obj.id}
                        className={`rounded-md border p-2 space-y-2 ${obj.selected ? 'border-primary ring-1 ring-primary' : 'border-input'}`}
                      >
                        <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={obj.selected}
                            onChange={() => toggleObject(obj.id)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          오브젝트 {i + 1}
                        </label>
                        <div className="aspect-square rounded bg-transparency-grid overflow-hidden flex items-center justify-center">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={obj.thumbnailUrl} alt={`오브젝트 ${i + 1}`} className="max-w-full max-h-full object-contain" />
                        </div>
                        <p className="text-[10px] text-muted-foreground text-center">
                          {obj.bounds.width}×{obj.bounds.height}
                        </p>
                        <div className="flex gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 shrink-0"
                            onClick={() => handleOpenEditor(obj)}
                            title="이 오브젝트 편집하기 (지우개 · 배경 트림)"
                          >
                            <Pencil className="w-3 h-3" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1 h-7 text-xs"
                            onClick={() => handleDownloadOne(obj, i)}
                          >
                            <Download className="w-3 h-3 mr-1" />
                            다운로드
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button
                    className="w-full"
                    onClick={handleDownloadZip}
                    disabled={zipping || selectedObjects.length === 0}
                  >
                    {zipping ? (
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4 mr-2" />
                    )}
                    선택 항목 ZIP으로 다운로드 ({selectedObjects.length}개)
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
    {editorSource && (
      <ObjectEditorModal
        sourceCanvas={editorSource.canvas}
        onCancel={() => setEditorSource(null)}
        onApply={result => handleApplyObjectEdit(editorSource.obj, result)}
      />
    )}
    </>
  )
}
