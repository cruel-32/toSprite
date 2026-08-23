"use client"

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Eraser, Redo2, Scissors, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { Label } from '@/components/ui/label'
import { findContentBounds } from '@/lib/objectSplit'

export interface ObjectEditResult {
  canvas: HTMLCanvasElement
  /** Cumulative shift (in source-canvas pixels) between the edited canvas's
   * origin and the original crop's origin, from trims applied inside the
   * editor. The caller adds this to the object's original bounds to find
   * where the edited canvas belongs in the full image. */
  offsetX: number
  offsetY: number
}

interface HistoryEntry {
  width: number
  height: number
  imageData: ImageData
  offsetX: number
  offsetY: number
}

// Caps memory use from per-action undo/redo snapshots; far more than anyone
// erasing a single object needs.
const MAX_HISTORY = 20

interface ObjectEditorModalProps {
  /** Snapshot of the object's current pixels, sized to its bounds. Copied
   * into the editor's own working canvas on mount - the caller's canvas is
   * never mutated. */
  sourceCanvas: HTMLCanvasElement
  onCancel: () => void
  onApply: (result: ObjectEditResult) => void
}

export function ObjectEditorModal({ sourceCanvas, onCancel, onApply }: ObjectEditorModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Photoshop-style linear undo/redo: every action (a full stroke, a trim)
  // is snapshotted onto `historyRef` before it runs. Undo moves the current
  // state onto `redoRef` and restores the previous snapshot; redo does the
  // reverse. Starting a *new* action after an undo discards the old future
  // (pushHistory clears redoRef), matching how Photoshop's history works.
  const historyRef = useRef<HistoryEntry[]>([])
  const redoRef = useRef<HistoryEntry[]>([])
  const offsetRef = useRef({ x: 0, y: 0 })
  const drawingRef = useRef(false)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)
  const lastClientPointRef = useRef<{ x: number; y: number } | null>(null)

  const [eraserActive, setEraserActive] = useState(true)
  const [brushSize, setBrushSize] = useState(24)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [cursor, setCursor] = useState({ x: 0, y: 0, size: 24, visible: false })

  // Seeds the working canvas from the object's current pixels. Runs again
  // whenever a different object is opened for editing.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = sourceCanvas.width
    canvas.height = sourceCanvas.height
    canvas.getContext('2d')?.drawImage(sourceCanvas, 0, 0)
    historyRef.current = []
    redoRef.current = []
    offsetRef.current = { x: 0, y: 0 }
    setCanUndo(false)
    setCanRedo(false)
    setMessage(null)
  }, [sourceCanvas])

  const captureEntry = useCallback((): HistoryEntry | null => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return null
    return {
      width: canvas.width,
      height: canvas.height,
      imageData: ctx.getImageData(0, 0, canvas.width, canvas.height),
      offsetX: offsetRef.current.x,
      offsetY: offsetRef.current.y,
    }
  }, [])

  const restoreEntry = useCallback((entry: HistoryEntry) => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.width = entry.width
    canvas.height = entry.height
    ctx.putImageData(entry.imageData, 0, 0)
    offsetRef.current = { x: entry.offsetX, y: entry.offsetY }
  }, [])

  // Call before any mutating action starts, so that action becomes one undo
  // step. Starting a fresh action invalidates whatever redo path existed.
  const pushHistory = useCallback(() => {
    const entry = captureEntry()
    if (!entry) return
    historyRef.current.push(entry)
    if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift()
    redoRef.current = []
    setCanUndo(true)
    setCanRedo(false)
  }, [captureEntry])

  const handleUndo = useCallback(() => {
    const entry = historyRef.current.pop()
    if (!entry) return
    const current = captureEntry()
    if (current) {
      redoRef.current.push(current)
      if (redoRef.current.length > MAX_HISTORY) redoRef.current.shift()
    }
    restoreEntry(entry)
    setCanUndo(historyRef.current.length > 0)
    setCanRedo(redoRef.current.length > 0)
    setMessage(null)
  }, [captureEntry, restoreEntry])

  const handleRedo = useCallback(() => {
    const entry = redoRef.current.pop()
    if (!entry) return
    const current = captureEntry()
    if (current) {
      historyRef.current.push(current)
      if (historyRef.current.length > MAX_HISTORY) historyRef.current.shift()
    }
    restoreEntry(entry)
    setCanUndo(historyRef.current.length > 0)
    setCanRedo(redoRef.current.length > 0)
    setMessage(null)
  }, [captureEntry, restoreEntry])

  // Ctrl/Cmd+Z to undo, Ctrl/Cmd+Shift+Z (or Ctrl+Y) to redo - the standard
  // Photoshop-style bindings.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === 'z') {
        e.preventDefault()
        if (e.shiftKey) handleRedo(); else handleUndo()
      } else if (key === 'y') {
        e.preventDefault()
        handleRedo()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleUndo, handleRedo])

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY }
  }

  // Drives the custom circular brush cursor, sized in on-screen (CSS) pixels
  // so it visually matches the brush's footprint even when the canvas is
  // displayed scaled up/down from its actual pixel dimensions.
  const updateCursor = useCallback((clientX: number, clientY: number, visible: boolean) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const displaySize = brushSize * (rect.width / canvas.width)
    setCursor({ x: clientX - rect.left, y: clientY - rect.top, size: displaySize, visible })
  }, [brushSize])

  // Keeps the cursor circle's on-screen size in sync when the brush size
  // slider changes while the pointer is already hovering the canvas.
  useEffect(() => {
    if (!lastClientPointRef.current) return
    updateCursor(lastClientPointRef.current.x, lastClientPointRef.current.y, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brushSize])

  const handlePointerEnter = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    lastClientPointRef.current = { x: e.clientX, y: e.clientY }
    updateCursor(e.clientX, e.clientY, true)
  }, [updateCursor])

  const handlePointerLeave = useCallback(() => {
    lastClientPointRef.current = null
    setCursor(c => ({ ...c, visible: false }))
  }, [])

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    lastClientPointRef.current = { x: e.clientX, y: e.clientY }
    updateCursor(e.clientX, e.clientY, true)
    if (!eraserActive) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.setPointerCapture(e.pointerId)
    pushHistory()
    drawingRef.current = true
    const point = getCanvasPoint(e)
    lastPointRef.current = point
    ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.arc(point.x, point.y, brushSize / 2, 0, Math.PI * 2)
    ctx.fill()
    setMessage(null)
  }, [eraserActive, pushHistory, brushSize, updateCursor])

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    lastClientPointRef.current = { x: e.clientX, y: e.clientY }
    updateCursor(e.clientX, e.clientY, true)
    if (!drawingRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const point = getCanvasPoint(e)
    const last = lastPointRef.current ?? point
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = brushSize
    ctx.beginPath()
    ctx.moveTo(last.x, last.y)
    ctx.lineTo(point.x, point.y)
    ctx.stroke()
    lastPointRef.current = point
  }, [brushSize, updateCursor])

  const endStroke = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    drawingRef.current = false
    lastPointRef.current = null
    const canvas = canvasRef.current
    if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
  }, [])

  const handleTrim = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || canvas.width === 0) return
    const bounds = findContentBounds(ctx.getImageData(0, 0, canvas.width, canvas.height))
    if (!bounds) {
      setMessage('잘라낼 불투명 영역이 없어요.')
      return
    }
    if (bounds.x === 0 && bounds.y === 0 && bounds.width === canvas.width && bounds.height === canvas.height) {
      setMessage('이미 여백이 없어요.')
      return
    }
    pushHistory()
    const cropped = ctx.getImageData(bounds.x, bounds.y, bounds.width, bounds.height)
    offsetRef.current = { x: offsetRef.current.x + bounds.x, y: offsetRef.current.y + bounds.y }
    canvas.width = bounds.width
    canvas.height = bounds.height
    ctx.putImageData(cropped, 0, 0)
    setMessage('여백을 잘라냈어요.')
  }, [pushHistory])

  const handleApply = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    onApply({ canvas, offsetX: offsetRef.current.x, offsetY: offsetRef.current.y })
  }, [onApply])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-xl rounded-lg border bg-background shadow-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="text-sm font-medium">오브젝트 편집</h3>
          <Button variant="ghost" size="icon" onClick={onCancel}>
            <X className="w-4 h-4" />
          </Button>
        </div>

        <div className="p-4 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant={eraserActive ? 'default' : 'outline'}
              size="sm"
              onClick={() => setEraserActive(v => !v)}
            >
              <Eraser className="w-3.5 h-3.5 mr-1" />
              지우개
            </Button>
            <Button variant="outline" size="sm" onClick={handleTrim} title="지워진 부분을 반영해 여백을 잘라내요">
              <Scissors className="w-3.5 h-3.5 mr-1" />
              배경 트림
            </Button>
            <Button variant="outline" size="sm" onClick={handleUndo} disabled={!canUndo} title="실행 취소 (Ctrl/Cmd+Z)">
              <Undo2 className="w-3.5 h-3.5 mr-1" />
              실행 취소
            </Button>
            <Button variant="outline" size="sm" onClick={handleRedo} disabled={!canRedo} title="다시 실행 (Ctrl/Cmd+Shift+Z)">
              <Redo2 className="w-3.5 h-3.5 mr-1" />
              다시 실행
            </Button>
          </div>

          {eraserActive && (
            <div className="space-y-1">
              <div className="flex justify-between">
                <Label>브러시 크기</Label>
                <span className="text-sm font-medium">{brushSize}px</span>
              </div>
              <Slider value={[brushSize]} min={4} max={120} step={1} onValueChange={([v]) => setBrushSize(v)} />
            </div>
          )}

          {message && <p className="text-xs text-muted-foreground">{message}</p>}

          <div className="rounded-md border bg-transparency-grid overflow-auto max-h-[55vh] flex items-center justify-center p-2">
            <div className="relative inline-block leading-none">
              <canvas
                ref={canvasRef}
                className="max-w-full h-auto touch-none block"
                style={{ cursor: eraserActive ? 'none' : 'default' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerEnter={handlePointerEnter}
                onPointerUp={endStroke}
                onPointerCancel={endStroke}
                onPointerLeave={e => { endStroke(e); handlePointerLeave() }}
              />
              {eraserActive && cursor.visible && (
                <div
                  className="pointer-events-none absolute rounded-full border-2 border-foreground bg-foreground/10"
                  style={{
                    left: cursor.x - cursor.size / 2,
                    top: cursor.y - cursor.size / 2,
                    width: cursor.size,
                    height: cursor.size,
                  }}
                />
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onCancel}>취소</Button>
            <Button size="sm" onClick={handleApply}>
              <Check className="w-3.5 h-3.5 mr-1" />
              적용
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
