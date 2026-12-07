"use client"

import React, { forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback } from 'react'
import { Play, Pause, SkipBack, SkipForward, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { formatTime } from '@/lib/utils'
import { moveCrop, resizeCrop, type ResizeHandle } from '@/lib/crop'
import type { CropArea } from '@/lib/types'

const MIN_RANGE_DURATION = 0.1

interface VideoPlayerProps {
  videoId: string
  cropArea?: CropArea | null
  lockAspectRatio?: boolean
  onCropChange?: (crop: CropArea) => void
  onTimeUpdate?: (time: number) => void
  onDurationChange?: (duration: number) => void
  onVideoLoad?: (width: number, height: number) => void
  /** Marked loop/extraction range — dragging the seek-bar markers edits this,
   * and playback loops within it instead of playing past it. */
  startTime: number
  endTime: number
  onRangeChange?: (patch: { startTime?: number; endTime?: number }) => void
}

export interface VideoPlayerHandle {
  captureFrame: (crop?: CropArea | null) => HTMLCanvasElement | null
  seekTo: (time: number) => void
}

type DragInfo = {
  handle: 'move' | ResizeHandle
  startClientX: number
  startClientY: number
  startCrop: CropArea
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(function VideoPlayer({
  videoId,
  cropArea,
  lockAspectRatio = false,
  onCropChange,
  onTimeUpdate,
  onDurationChange,
  onVideoLoad,
  startTime,
  endTime,
  onRangeChange
}, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const seekBarRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragInfo | null>(null)
  const rangeDragRef = useRef<{ edge: 'start' | 'end' } | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 })
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 })

  const updateDisplaySize = useCallback(() => {
    if (!videoRef.current || !containerRef.current) return
    const rect = videoRef.current.getBoundingClientRect()
    setDisplaySize({ width: rect.width, height: rect.height })
  }, [])

  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    setDuration(video.duration)
    onDurationChange?.(video.duration)
    setVideoSize({ width: video.videoWidth, height: video.videoHeight })
    onVideoLoad?.(video.videoWidth, video.videoHeight)
    updateDisplaySize()
  }, [onDurationChange, onVideoLoad, updateDisplaySize])

  useImperativeHandle(ref, () => ({
    captureFrame: (crop) => {
      const video = videoRef.current
      if (!video || video.videoWidth === 0) return null

      const sx = crop?.x ?? 0
      const sy = crop?.y ?? 0
      const sw = crop?.width ?? video.videoWidth
      const sh = crop?.height ?? video.videoHeight

      const canvas = document.createElement('canvas')
      canvas.width = sw
      canvas.height = sh
      const ctx = canvas.getContext('2d')
      if (!ctx) return null

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh)
      return canvas
    },
    seekTo: (t) => {
      const video = videoRef.current
      if (!video) return
      video.currentTime = t
      setCurrentTime(t)
      onTimeUpdate?.(t)
    }
  }), [onTimeUpdate])

  // Loop playback within [startTime, endTime] instead of playing past it —
  // that marked range is what actually gets extracted.
  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current
    if (!video || isSeeking) return

    if (video.currentTime >= endTime - 0.02) {
      video.currentTime = startTime
      setCurrentTime(startTime)
      onTimeUpdate?.(startTime)
      return
    }

    setCurrentTime(video.currentTime)
    onTimeUpdate?.(video.currentTime)
  }, [isSeeking, startTime, endTime, onTimeUpdate])

  const handleEnded = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = startTime
    setCurrentTime(startTime)
    onTimeUpdate?.(startTime)
    video.play()
  }, [startTime, onTimeUpdate])

  useEffect(() => {
    window.addEventListener('resize', updateDisplaySize)
    return () => window.removeEventListener('resize', updateDisplaySize)
  }, [updateDisplaySize])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (isPlaying) {
      video.pause()
    } else {
      // If we're sitting exactly at (or past) the marked end, restart from the marked start.
      if (video.currentTime >= endTime - 0.02) {
        video.currentTime = startTime
        setCurrentTime(startTime)
        onTimeUpdate?.(startTime)
      }
      video.play()
    }
  }, [isPlaying, startTime, endTime, onTimeUpdate])

  const handleSeek = useCallback((value: number[]) => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = value[0]
    setCurrentTime(value[0])
    onTimeUpdate?.(value[0])
  }, [onTimeUpdate])

  const handleSeekStart = useCallback(() => setIsSeeking(true), [])
  const handleSeekEnd = useCallback(() => setIsSeeking(false), [])

  const skipToStart = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = 0
    setCurrentTime(0)
    onTimeUpdate?.(0)
  }, [onTimeUpdate])

  const skipToEnd = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    video.currentTime = duration
    setCurrentTime(duration)
    onTimeUpdate?.(duration)
  }, [duration, onTimeUpdate])

  const stepBackward = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const t = Math.max(0, video.currentTime - 1 / 30)
    video.currentTime = t
    setCurrentTime(t)
    onTimeUpdate?.(t)
  }, [onTimeUpdate])

  const stepForward = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    const t = Math.min(duration, video.currentTime + 1 / 30)
    video.currentTime = t
    setCurrentTime(t)
    onTimeUpdate?.(t)
  }, [duration, onTimeUpdate])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }

      if (e.code === 'Space') {
        e.preventDefault()
        togglePlay()
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault()
        if (e.shiftKey) skipToStart()
        else stepBackward()
      } else if (e.code === 'ArrowRight') {
        e.preventDefault()
        if (e.shiftKey) skipToEnd()
        else stepForward()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [togglePlay, skipToStart, skipToEnd, stepBackward, stepForward])

  // Draggable start/end markers overlaid on the seek bar — this marked range
  // is what actually gets extracted, and playback loops within it.
  const beginRangeDrag = useCallback((edge: 'start' | 'end') => (e: React.PointerEvent) => {
    if (!onRangeChange) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    rangeDragRef.current = { edge }
  }, [onRangeChange])

  const handleRangeDragMove = useCallback((e: React.PointerEvent) => {
    const drag = rangeDragRef.current
    if (!drag || !onRangeChange) return
    const rect = seekBarRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || !duration) return
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const t = ratio * duration
    if (drag.edge === 'start') {
      onRangeChange({ startTime: Math.max(0, Math.min(t, endTime - MIN_RANGE_DURATION)) })
    } else {
      onRangeChange({ endTime: Math.min(duration, Math.max(t, startTime + MIN_RANGE_DURATION)) })
    }
  }, [onRangeChange, duration, startTime, endTime])

  const endRangeDrag = useCallback(() => {
    rangeDragRef.current = null
  }, [])

  // `object-contain` letterboxes/pillarboxes the video whenever its aspect ratio
  // doesn't match the container, so the rendered pixels are a smaller, centered
  // box inside the <video> element rather than the whole element.
  const getVideoContentBox = useCallback(() => {
    if (videoSize.width === 0 || videoSize.height === 0 || displaySize.width === 0 || displaySize.height === 0) {
      return null
    }
    const scale = Math.min(displaySize.width / videoSize.width, displaySize.height / videoSize.height)
    const width = videoSize.width * scale
    const height = videoSize.height * scale
    return {
      scale,
      width,
      height,
      offsetX: (displaySize.width - width) / 2,
      offsetY: (displaySize.height - height) / 2,
    }
  }, [videoSize, displaySize])

  const getCropOverlayStyle = () => {
    const contentBox = getVideoContentBox()
    if (!cropArea || !contentBox) return null
    return {
      left: contentBox.offsetX + cropArea.x * contentBox.scale,
      top: contentBox.offsetY + cropArea.y * contentBox.scale,
      width: cropArea.width * contentBox.scale,
      height: cropArea.height * contentBox.scale,
    }
  }

  const cropOverlay = getCropOverlayStyle()

  const beginDrag = useCallback((handle: 'move' | ResizeHandle) => (e: React.PointerEvent) => {
    if (!cropArea || !onCropChange) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: cropArea,
    }
  }, [cropArea, onCropChange])

  const handleDragMove = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current
    const contentBox = getVideoContentBox()
    if (!drag || !onCropChange || !contentBox) return

    const dx = (e.clientX - drag.startClientX) / contentBox.scale
    const dy = (e.clientY - drag.startClientY) / contentBox.scale

    if (drag.handle === 'move') {
      onCropChange(moveCrop(drag.startCrop, dx, dy, videoSize.width, videoSize.height))
    } else {
      onCropChange(resizeCrop(drag.startCrop, drag.handle, dx, dy, videoSize.width, videoSize.height, lockAspectRatio))
    }
  }, [onCropChange, videoSize, getVideoContentBox, lockAspectRatio])

  const endDrag = useCallback(() => {
    dragRef.current = null
  }, [])

  const dragHandlers = (handle: 'move' | ResizeHandle) => ({
    onPointerDown: beginDrag(handle),
    onPointerMove: handleDragMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  })

  const cornerHandleClass = "absolute w-4 h-4 -m-2 flex items-center justify-center"
  const cornerDotClass = "w-3 h-3 border-2 border-primary bg-background rounded-sm"

  return (
    <div className="space-y-4">
      <div
        ref={containerRef}
        className="relative bg-transparency-grid rounded-lg overflow-hidden aspect-video"
      >
        <video
          ref={videoRef}
          src={`/api/upload/${videoId}`}
          className="w-full h-full object-contain"
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onLoadedData={updateDisplaySize}
        />

        {cropArea && cropOverlay && (
          <>
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute bg-black/60" style={{ left: 0, top: 0, right: 0, height: cropOverlay.top }} />
              <div className="absolute bg-black/60" style={{ left: 0, top: cropOverlay.top + cropOverlay.height, right: 0, bottom: 0 }} />
              <div className="absolute bg-black/60" style={{ left: 0, top: cropOverlay.top, width: cropOverlay.left, height: cropOverlay.height }} />
              <div className="absolute bg-black/60" style={{ left: cropOverlay.left + cropOverlay.width, top: cropOverlay.top, right: 0, height: cropOverlay.height }} />
            </div>

            <div
              className="absolute border-2 border-primary touch-none"
              style={{
                left: cropOverlay.left,
                top: cropOverlay.top,
                width: cropOverlay.width,
                height: cropOverlay.height,
                cursor: onCropChange ? 'move' : undefined,
              }}
              {...(onCropChange ? dragHandlers('move') : {})}
            >
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-primary/40 pointer-events-none" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-primary/40 pointer-events-none" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-primary/40 pointer-events-none" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-primary/40 pointer-events-none" />

              <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded whitespace-nowrap pointer-events-none">
                {cropArea.width} × {cropArea.height}
              </div>

              {onCropChange && (
                <>
                  <div className={cornerHandleClass} style={{ left: 0, top: 0, cursor: 'nwse-resize' }} {...dragHandlers('nw')}><div className={cornerDotClass} /></div>
                  <div className={cornerHandleClass} style={{ right: 0, top: 0, left: 'auto', cursor: 'nesw-resize' }} {...dragHandlers('ne')}><div className={cornerDotClass} /></div>
                  <div className={cornerHandleClass} style={{ left: 0, bottom: 0, top: 'auto', cursor: 'nesw-resize' }} {...dragHandlers('sw')}><div className={cornerDotClass} /></div>
                  <div className={cornerHandleClass} style={{ right: 0, bottom: 0, left: 'auto', top: 'auto', cursor: 'nwse-resize' }} {...dragHandlers('se')}><div className={cornerDotClass} /></div>
                  <div className="absolute h-3 -top-1.5 touch-none" style={{ left: '20%', right: '20%', cursor: 'ns-resize' }} {...dragHandlers('n')} />
                  <div className="absolute h-3 -bottom-1.5 touch-none" style={{ left: '20%', right: '20%', cursor: 'ns-resize' }} {...dragHandlers('s')} />
                  <div className="absolute w-3 -left-1.5 touch-none" style={{ top: '20%', bottom: '20%', cursor: 'ew-resize' }} {...dragHandlers('w')} />
                  <div className="absolute w-3 -right-1.5 touch-none" style={{ top: '20%', bottom: '20%', cursor: 'ew-resize' }} {...dragHandlers('e')} />
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className="space-y-3 bg-card p-4 rounded-lg border">
        <div ref={seekBarRef} className="relative py-2">
          <Slider
            value={[currentTime]}
            min={0}
            max={duration || 100}
            step={0.01}
            onValueChange={handleSeek}
            onPointerDown={handleSeekStart}
            onPointerUp={handleSeekEnd}
            className="cursor-pointer"
          />

          {duration > 0 && (
            <>
              <div
                className="absolute top-1/2 -translate-y-1/2 h-2 bg-primary/25 pointer-events-none"
                style={{
                  left: `${(startTime / duration) * 100}%`,
                  width: `${Math.max(0, (endTime - startTime) / duration) * 100}%`,
                }}
              />
              <div
                className="absolute top-1/2 -translate-y-1/2 -ml-1 w-2 h-4 bg-primary rounded-sm cursor-ew-resize touch-none z-10"
                style={{ left: `${(startTime / duration) * 100}%` }}
                onPointerDown={beginRangeDrag('start')}
                onPointerMove={handleRangeDragMove}
                onPointerUp={endRangeDrag}
                onPointerCancel={endRangeDrag}
                title="시작 지점 (드래그해서 이동)"
              />
              <div
                className="absolute top-1/2 -translate-y-1/2 -ml-1 w-2 h-4 bg-primary rounded-sm cursor-ew-resize touch-none z-10"
                style={{ left: `${(endTime / duration) * 100}%` }}
                onPointerDown={beginRangeDrag('end')}
                onPointerMove={handleRangeDragMove}
                onPointerUp={endRangeDrag}
                onPointerCancel={endRangeDrag}
                title="종료 지점 (드래그해서 이동)"
              />
            </>
          )}
        </div>

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>

        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="icon" onClick={skipToStart} title="처음으로 (Shift + ←)">
            <SkipBack className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={stepBackward} title="이전 프레임 (←)">
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button size="icon" onClick={togglePlay} title="재생/일시정지 (Space)">
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </Button>
          <Button variant="outline" size="icon" onClick={stepForward} title="다음 프레임 (→)">
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={skipToEnd} title="끝으로 (Shift + →)">
            <SkipForward className="w-4 h-4" />
          </Button>
        </div>

        <p className="text-xs text-center text-muted-foreground">
          단축키: Space (재생/일시정지), ← → (프레임 이동), Shift+← → (처음/끝)
        </p>
      </div>
    </div>
  )
})
