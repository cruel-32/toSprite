"use client"

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Play, Pause, X, Copy, Move, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'

const THUMB_SIZE = 64
const THUMB_GAP = 4
const MAX_DETAIL_SIZE = 420

/** One position in the final sequence — see lib/types.ts SpriteFrameItem.
 * `id` is a stable per-occurrence key (independent from frameIndex) so the
 * same source frame can appear more than once (duplication) with its own
 * position offset and its own React/drag identity. */
export interface SequenceItem {
  id: string
  frameIndex: number
  offsetX: number
  offsetY: number
}

interface SpritePreviewProps {
  frameUrls: string[]
  items: SequenceItem[]
  onItemsChange: (items: SequenceItem[]) => void
  fps: number
}

export function SpritePreview({ frameUrls, items, onItemsChange, fps }: SpritePreviewProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [dragState, setDragState] = useState<{ fromIndex: number; dropIndex: number } | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playIndex, setPlayIndex] = useState(0)
  const [detailItemId, setDetailItemId] = useState<string | null>(null)
  // All extracted frames share the source video's (cropped) resolution, so one
  // measurement is reused everywhere an offset needs to be scaled to pixels.
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null)

  const handleFrameImgLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    if (naturalSize) return
    const img = e.currentTarget
    if (img.naturalWidth && img.naturalHeight) {
      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight })
    }
  }, [naturalSize])

  useEffect(() => {
    if (!isPlaying || items.length === 0) return
    const intervalMs = Math.max(16, 1000 / Math.max(1, fps))
    const id = setInterval(() => {
      setPlayIndex(prev => (prev + 1) % items.length)
    }, intervalMs)
    return () => clearInterval(id)
  }, [isPlaying, items.length, fps])

  useEffect(() => {
    if (playIndex >= items.length) setPlayIndex(0)
  }, [items.length, playIndex])

  const togglePlay = useCallback(() => setIsPlaying(prev => !prev), [])

  const computeDropIndex = useCallback((clientX: number, clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return items.length
    const slot = THUMB_SIZE + THUMB_GAP
    // The strip now wraps into multiple rows, so the drop index needs both
    // axes: which row the pointer is over, then which column within it.
    const itemsPerRow = Math.max(1, Math.floor((rect.width + THUMB_GAP) / slot))
    const col = Math.max(0, Math.min(itemsPerRow, Math.round((clientX - rect.left) / slot)))
    const row = Math.max(0, Math.floor((clientY - rect.top) / slot))
    const index = row * itemsPerRow + col
    return Math.max(0, Math.min(items.length, index))
  }, [items.length])

  const beginDrag = useCallback((fromIndex: number) => (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setIsPlaying(false)
    setDragState({ fromIndex, dropIndex: fromIndex })
  }, [])

  const handleDragMove = useCallback((e: React.PointerEvent) => {
    if (!dragState) return
    const dropIndex = computeDropIndex(e.clientX, e.clientY)
    setDragState(prev => (prev ? { ...prev, dropIndex } : prev))
  }, [dragState, computeDropIndex])

  const endDrag = useCallback(() => {
    if (dragState) {
      const { fromIndex } = dragState
      let { dropIndex } = dragState
      if (dropIndex !== fromIndex && dropIndex !== fromIndex + 1) {
        const next = [...items]
        const [moved] = next.splice(fromIndex, 1)
        if (dropIndex > fromIndex) dropIndex -= 1
        next.splice(dropIndex, 0, moved)
        onItemsChange(next)
      }
    }
    setDragState(null)
  }, [dragState, items, onItemsChange])

  const handleDelete = useCallback((position: number) => (e: React.SyntheticEvent) => {
    e.stopPropagation()
    if (items.length <= 1) return
    const removedId = items[position]?.id
    onItemsChange(items.filter((_, i) => i !== position))
    if (detailItemId === removedId) setDetailItemId(null)
  }, [items, onItemsChange, detailItemId])

  const handleDuplicate = useCallback((position: number) => (e: React.SyntheticEvent) => {
    e.stopPropagation()
    const original = items[position]
    if (!original) return
    const next = [...items]
    next.splice(position + 1, 0, { ...original, id: crypto.randomUUID() })
    onItemsChange(next)
  }, [items, onItemsChange])

  const updateItemOffset = useCallback((id: string, offsetX: number, offsetY: number) => {
    onItemsChange(items.map(it => (it.id === id ? { ...it, offsetX, offsetY } : it)))
  }, [items, onItemsChange])

  if (frameUrls.length === 0 || items.length === 0) return null

  const currentItem = items[Math.min(playIndex, items.length - 1)]
  const scale = naturalSize ? Math.min(MAX_DETAIL_SIZE / naturalSize.width, MAX_DETAIL_SIZE / naturalSize.height, 1) : 1
  const boxWidth = naturalSize ? naturalSize.width * scale : undefined
  const boxHeight = naturalSize ? naturalSize.height * scale : undefined

  const detailItem = detailItemId ? items.find(it => it.id === detailItemId) ?? null : null
  const detailPosition = detailItem ? items.indexOf(detailItem) : -1

  return (
    <div className="space-y-3">
      <div
        className="relative bg-transparency-grid rounded-lg overflow-hidden mx-auto"
        style={{ width: boxWidth ?? '100%', height: boxHeight ?? 'auto', aspectRatio: naturalSize ? undefined : '16/9' }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={frameUrls[currentItem.frameIndex]}
          alt={`프레임 ${playIndex + 1}`}
          onLoad={handleFrameImgLoad}
          className="absolute"
          style={{
            width: boxWidth ?? '100%',
            height: boxHeight ?? '100%',
            left: currentItem.offsetX * scale,
            top: currentItem.offsetY * scale,
          }}
        />
      </div>

      <div className="flex items-center justify-center gap-2">
        <Button size="icon" onClick={togglePlay} title="재생/일시정지">
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </Button>
        <span className="text-sm text-muted-foreground">
          {playIndex + 1} / {items.length}
        </span>
      </div>

      <p className="text-xs text-muted-foreground">
        프레임을 드래그해서 순서를 바꾸고, 클릭하면 위 미리보기가 그 프레임으로 바뀌어요. 이동 아이콘을 누르면 이미지 위치를 조정할 수 있어요. 이 순서대로 최종 결과물이 만들어져요.
      </p>

      <div className="rounded-lg border bg-muted/30 p-2">
        <div
          ref={trackRef}
          className="relative flex flex-wrap gap-1"
        >
          {items.map((item, position) => (
            <React.Fragment key={item.id}>
              {dragState && dragState.dropIndex === position && (
                <div className="w-0.5 shrink-0 rounded-full bg-primary" style={{ height: THUMB_SIZE }} />
              )}
              <div
                className={`relative shrink-0 rounded-md border-2 overflow-hidden cursor-pointer touch-none select-none ${
                  dragState?.fromIndex === position ? 'opacity-50' : ''
                } ${playIndex === position ? 'border-primary' : 'border-transparent'}`}
                style={{ width: THUMB_SIZE, height: THUMB_SIZE }}
                onPointerDown={beginDrag(position)}
                onPointerMove={handleDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onClick={() => { setIsPlaying(false); setPlayIndex(position) }}
                title={`프레임 ${position + 1} (클릭하면 미리보기로 표시)`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={frameUrls[item.frameIndex]}
                  alt={`프레임 ${position + 1}`}
                  className="w-full h-full object-cover bg-transparency-grid pointer-events-none"
                />
                <span className="absolute bottom-0 right-0 px-1 text-[9px] bg-background/80 rounded-tl pointer-events-none">
                  {position + 1}
                </span>
                <button
                  className={`absolute top-0 left-0 p-0.5 rounded-br ${
                    item.offsetX !== 0 || item.offsetY !== 0
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background/80 hover:bg-primary hover:text-primary-foreground'
                  }`}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => { e.stopPropagation(); setDetailItemId(item.id) }}
                  title="이미지 위치 조정"
                >
                  <Move className="w-2.5 h-2.5" />
                </button>
                <button
                  className="absolute top-0 right-0 p-0.5 bg-background/80 hover:bg-destructive hover:text-destructive-foreground rounded-bl"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={handleDelete(position)}
                  title="프레임 삭제"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
                <button
                  className="absolute bottom-0 left-0 p-0.5 bg-background/80 hover:bg-primary hover:text-primary-foreground rounded-tr"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={handleDuplicate(position)}
                  title="프레임 복제"
                >
                  <Copy className="w-2.5 h-2.5" />
                </button>
              </div>
            </React.Fragment>
          ))}
          {dragState && dragState.dropIndex === items.length && (
            <div className="w-0.5 shrink-0 rounded-full bg-primary" style={{ height: THUMB_SIZE }} />
          )}
        </div>
      </div>

      {detailItem && detailPosition >= 0 && (
        <FrameDetailView
          frameUrl={frameUrls[detailItem.frameIndex]}
          item={detailItem}
          position={detailPosition}
          naturalSize={naturalSize}
          onChange={(offsetX, offsetY) => updateItemOffset(detailItem.id, offsetX, offsetY)}
          onClose={() => setDetailItemId(null)}
        />
      )}
    </div>
  )
}

interface FrameDetailViewProps {
  frameUrl: string
  item: SequenceItem
  position: number
  naturalSize: { width: number; height: number } | null
  onChange: (offsetX: number, offsetY: number) => void
  onClose: () => void
}

function FrameDetailView({ frameUrl, item, position, naturalSize, onChange, onClose }: FrameDetailViewProps) {
  const dragRef = useRef<{ startClientX: number; startClientY: number; startOffsetX: number; startOffsetY: number } | null>(null)
  const [liveOffset, setLiveOffset] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const scale = naturalSize ? Math.min(MAX_DETAIL_SIZE / naturalSize.width, MAX_DETAIL_SIZE / naturalSize.height, 1) : 1
  const boxWidth = naturalSize ? naturalSize.width * scale : MAX_DETAIL_SIZE
  const boxHeight = naturalSize ? naturalSize.height * scale : MAX_DETAIL_SIZE

  const offsetX = liveOffset ? liveOffset.x : item.offsetX
  const offsetY = liveOffset ? liveOffset.y : item.offsetY

  const beginPan = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { startClientX: e.clientX, startClientY: e.clientY, startOffsetX: item.offsetX, startOffsetY: item.offsetY }
    setLiveOffset({ x: item.offsetX, y: item.offsetY })
  }, [item.offsetX, item.offsetY])

  const handlePanMove = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = (e.clientX - drag.startClientX) / scale
    const dy = (e.clientY - drag.startClientY) / scale
    setLiveOffset({ x: drag.startOffsetX + dx, y: drag.startOffsetY + dy })
  }, [scale])

  const endPan = useCallback(() => {
    if (dragRef.current && liveOffset) {
      onChange(Math.round(liveOffset.x), Math.round(liveOffset.y))
    }
    dragRef.current = null
    setLiveOffset(null)
  }, [liveOffset, onChange])

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-card rounded-lg border p-4 space-y-3 max-w-full"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <h3 className="font-medium">프레임 {position + 1} 위치 조정</h3>
          <Button variant="ghost" size="icon" onClick={onClose} title="닫기">
            <X className="w-4 h-4" />
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          이미지를 드래그해서 프레임 안에서의 위치를 옮길 수 있어요. 프레임 밖으로 나간 부분은 잘리고, 비는 자리는 투명하게 남아요.
        </p>

        <div
          className="relative bg-transparency-grid rounded-md overflow-hidden touch-none cursor-grab mx-auto"
          style={{ width: boxWidth, height: boxHeight }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={frameUrl}
            alt={`프레임 ${position + 1}`}
            className="absolute select-none"
            draggable={false}
            style={{
              width: boxWidth,
              height: boxHeight,
              left: offsetX * scale,
              top: offsetY * scale,
            }}
            onPointerDown={beginPan}
            onPointerMove={handlePanMove}
            onPointerUp={endPan}
            onPointerCancel={endPan}
          />
        </div>

        <div className="flex items-end gap-3">
          <div className="flex-1 space-y-1">
            <Label htmlFor="frame-offset-x" className="text-xs">가로 위치 (px)</Label>
            <DebouncedNumberInput
              id="frame-offset-x"
              value={offsetX}
              step={1}
              onCommit={value => onChange(Math.round(value), Math.round(offsetY))}
            />
          </div>
          <div className="flex-1 space-y-1">
            <Label htmlFor="frame-offset-y" className="text-xs">세로 위치 (px)</Label>
            <DebouncedNumberInput
              id="frame-offset-y"
              value={offsetY}
              step={1}
              onCommit={value => onChange(Math.round(offsetX), Math.round(value))}
            />
          </div>
          <Button variant="outline" size="icon" onClick={() => onChange(0, 0)} title="위치 초기화">
            <RotateCcw className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
