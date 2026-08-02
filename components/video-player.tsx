"use client"

import React, { forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback } from 'react'
import { Play, Pause, SkipBack, SkipForward, ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { formatTime } from '@/lib/utils'
import { moveCrop, resizeCrop, type ResizeHandle } from '@/lib/crop'
import type { CropArea } from '@/lib/types'

interface LoopRange {
  start: number
  end: number
}

interface VideoPlayerProps {
  src: string
  cropArea?: CropArea | null
  lockAspectRatio?: boolean
  onCropChange?: (crop: CropArea) => void
  /** While playing, wrap back to `start` whenever playback reaches `end`. */
  loopRange?: LoopRange | null
  /** If provided, the loop range markers on the seek bar become draggable. */
  onLoopRangeChange?: (range: LoopRange) => void
  onTimeUpdate?: (time: number) => void
  onDurationChange?: (duration: number) => void
  onVideoLoad?: (width: number, height: number) => void
}

export interface VideoPlayerHandle {
  /** Draws the current video frame (optionally cropped) onto an offscreen canvas. */
  captureFrame: (crop?: CropArea | null) => HTMLCanvasElement | null
  /** Seeks playback to the given time (seconds), without changing play/pause state. */
  seekTo: (time: number) => void
}

type DragInfo = {
  handle: 'move' | ResizeHandle
  startClientX: number
  startClientY: number
  startCrop: CropArea
}

export const VideoPlayer = forwardRef<VideoPlayerHandle, VideoPlayerProps>(function VideoPlayer({
  src,
  cropArea,
  lockAspectRatio = false,
  onCropChange,
  loopRange,
  onLoopRangeChange,
  onTimeUpdate,
  onDurationChange,
  onVideoLoad
}, ref) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const seekBarRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragInfo | null>(null)
  const rangeDragRef = useRef<'start' | 'end' | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 })
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 })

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
    seekTo: (time) => {
      if (!videoRef.current) return
      videoRef.current.currentTime = time
      setCurrentTime(time)
      onTimeUpdate?.(time)
    }
  }), [onTimeUpdate])

  const hasLoopRange = !!loopRange && loopRange.end > loopRange.start

  const togglePlay = useCallback(() => {
    if (!videoRef.current) return

    if (isPlaying) {
      videoRef.current.pause()
    } else {
      // Jump back into range before resuming if playback drifted outside it (e.g. via scrubbing)
      if (hasLoopRange && loopRange && (videoRef.current.currentTime < loopRange.start || videoRef.current.currentTime >= loopRange.end)) {
        videoRef.current.currentTime = loopRange.start
        setCurrentTime(loopRange.start)
      }
      videoRef.current.play()
    }
    setIsPlaying(!isPlaying)
  }, [isPlaying, hasLoopRange, loopRange])

  const handleTimeUpdate = useCallback(() => {
    if (!videoRef.current || isSeeking) return

    if (hasLoopRange && loopRange && isPlaying && videoRef.current.currentTime >= loopRange.end) {
      videoRef.current.currentTime = loopRange.start
      setCurrentTime(loopRange.start)
      onTimeUpdate?.(loopRange.start)
      return
    }

    const time = videoRef.current.currentTime
    setCurrentTime(time)
    onTimeUpdate?.(time)
  }, [isSeeking, onTimeUpdate, hasLoopRange, loopRange, isPlaying])

  const handleEnded = useCallback(() => {
    if (hasLoopRange && loopRange && videoRef.current) {
      videoRef.current.currentTime = loopRange.start
      videoRef.current.play()
      return
    }
    setIsPlaying(false)
  }, [hasLoopRange, loopRange])

  const handleLoadedMetadata = useCallback(() => {
    if (!videoRef.current) return
    const dur = videoRef.current.duration
    const vw = videoRef.current.videoWidth
    const vh = videoRef.current.videoHeight
    setDuration(dur)
    setVideoSize({ width: vw, height: vh })
    onDurationChange?.(dur)
    onVideoLoad?.(vw, vh)
  }, [onDurationChange, onVideoLoad])

  const updateDisplaySize = useCallback(() => {
    if (!videoRef.current || !containerRef.current) return
    const rect = videoRef.current.getBoundingClientRect()
    setDisplaySize({ width: rect.width, height: rect.height })
  }, [])

  useEffect(() => {
    updateDisplaySize()
    window.addEventListener('resize', updateDisplaySize)
    return () => window.removeEventListener('resize', updateDisplaySize)
  }, [updateDisplaySize])

  useEffect(() => {
    if (videoSize.width > 0) {
      updateDisplaySize()
    }
  }, [videoSize, updateDisplaySize])

  const handleSeek = useCallback((value: number[]) => {
    if (!videoRef.current) return
    const time = value[0]
    setCurrentTime(time)
    videoRef.current.currentTime = time
    onTimeUpdate?.(time)
  }, [onTimeUpdate])

  const handleSeekStart = useCallback(() => {
    setIsSeeking(true)
  }, [])

  const handleSeekEnd = useCallback(() => {
    setIsSeeking(false)
  }, [])

  const skipToStart = useCallback(() => {
    if (!videoRef.current) return
    videoRef.current.currentTime = 0
    setCurrentTime(0)
    onTimeUpdate?.(0)
  }, [onTimeUpdate])

  const skipToEnd = useCallback(() => {
    if (!videoRef.current) return
    videoRef.current.currentTime = duration
    setCurrentTime(duration)
    onTimeUpdate?.(duration)
  }, [duration, onTimeUpdate])

  const stepBackward = useCallback(() => {
    if (!videoRef.current) return
    const fps = 30
    const newTime = Math.max(0, videoRef.current.currentTime - 1 / fps)
    videoRef.current.currentTime = newTime
    setCurrentTime(newTime)
    onTimeUpdate?.(newTime)
  }, [onTimeUpdate])

  const stepForward = useCallback(() => {
    if (!videoRef.current) return
    const fps = 30
    const newTime = Math.min(duration, videoRef.current.currentTime + 1 / fps)
    videoRef.current.currentTime = newTime
    setCurrentTime(newTime)
    onTimeUpdate?.(newTime)
  }, [duration, onTimeUpdate])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't hijack Space/Arrow keys while the user is typing in a form field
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
        if (e.shiftKey) {
          skipToStart()
        } else {
          stepBackward()
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault()
        if (e.shiftKey) {
          skipToEnd()
        } else {
          stepForward()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [togglePlay, skipToStart, skipToEnd, stepBackward, stepForward])

  // `object-contain` letterboxes/pillarboxes the video whenever its aspect ratio
  // doesn't match the container, so the rendered pixels are a smaller, centered
  // box inside the <video> element rather than the whole element. All overlay
  // math needs to be relative to that inner content box, not the element box.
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

  // Calculate crop overlay position in display coordinates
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

  // Drag-to-adjust crop guides directly on the video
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

  // Drag-to-adjust the loop range markers directly on the seek bar
  const MIN_LOOP_RANGE_GAP = 0.05

  const timeFromClientX = useCallback((clientX: number) => {
    const rect = seekBarRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || duration === 0) return null
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return ratio * duration
  }, [duration])

  const beginRangeDrag = useCallback((handle: 'start' | 'end') => (e: React.PointerEvent) => {
    if (!onLoopRangeChange) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    rangeDragRef.current = handle
  }, [onLoopRangeChange])

  const handleRangeDragMove = useCallback((e: React.PointerEvent) => {
    const handle = rangeDragRef.current
    if (!handle || !onLoopRangeChange || !loopRange) return

    const time = timeFromClientX(e.clientX)
    if (time === null) return

    if (handle === 'start') {
      onLoopRangeChange({ start: Math.min(time, loopRange.end - MIN_LOOP_RANGE_GAP), end: loopRange.end })
    } else {
      onLoopRangeChange({ start: loopRange.start, end: Math.max(time, loopRange.start + MIN_LOOP_RANGE_GAP) })
    }
  }, [onLoopRangeChange, loopRange, timeFromClientX])

  const endRangeDrag = useCallback(() => {
    rangeDragRef.current = null
  }, [])

  const rangeDragHandlers = (handle: 'start' | 'end') => ({
    onPointerDown: beginRangeDrag(handle),
    onPointerMove: handleRangeDragMove,
    onPointerUp: endRangeDrag,
    onPointerCancel: endRangeDrag,
  })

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
        className="relative bg-black rounded-lg overflow-hidden aspect-video"
      >
        <video
          ref={videoRef}
          src={src}
          className="w-full h-full object-contain"
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={handleEnded}
          onLoadedData={updateDisplaySize}
        />

        {/* Crop overlay */}
        {cropArea && cropOverlay && (
          <>
            {/* Darkened areas outside crop */}
            <div className="absolute inset-0 pointer-events-none">
              {/* Top */}
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: 0,
                  right: 0,
                  height: cropOverlay.top,
                }}
              />
              {/* Bottom */}
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: cropOverlay.top + cropOverlay.height,
                  right: 0,
                  bottom: 0,
                }}
              />
              {/* Left */}
              <div
                className="absolute bg-black/60"
                style={{
                  left: 0,
                  top: cropOverlay.top,
                  width: cropOverlay.left,
                  height: cropOverlay.height,
                }}
              />
              {/* Right */}
              <div
                className="absolute bg-black/60"
                style={{
                  left: cropOverlay.left + cropOverlay.width,
                  top: cropOverlay.top,
                  right: 0,
                  height: cropOverlay.height,
                }}
              />
            </div>

            {/* Crop border (draggable to move) */}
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
              {/* Grid lines (rule of thirds) */}
              <div className="absolute left-1/3 top-0 bottom-0 w-px bg-primary/40 pointer-events-none" />
              <div className="absolute left-2/3 top-0 bottom-0 w-px bg-primary/40 pointer-events-none" />
              <div className="absolute top-1/3 left-0 right-0 h-px bg-primary/40 pointer-events-none" />
              <div className="absolute top-2/3 left-0 right-0 h-px bg-primary/40 pointer-events-none" />

              {/* Size label */}
              <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded whitespace-nowrap pointer-events-none">
                {cropArea.width} × {cropArea.height}
              </div>

              {onCropChange && (
                <>
                  {/* Corner resize handles */}
                  <div className={cornerHandleClass} style={{ left: 0, top: 0, cursor: 'nwse-resize' }} {...dragHandlers('nw')}>
                    <div className={cornerDotClass} />
                  </div>
                  <div className={cornerHandleClass} style={{ right: 0, top: 0, left: 'auto', cursor: 'nesw-resize' }} {...dragHandlers('ne')}>
                    <div className={cornerDotClass} />
                  </div>
                  <div className={cornerHandleClass} style={{ left: 0, bottom: 0, top: 'auto', cursor: 'nesw-resize' }} {...dragHandlers('sw')}>
                    <div className={cornerDotClass} />
                  </div>
                  <div className={cornerHandleClass} style={{ right: 0, bottom: 0, left: 'auto', top: 'auto', cursor: 'nwse-resize' }} {...dragHandlers('se')}>
                    <div className={cornerDotClass} />
                  </div>

                  {/* Edge resize handles */}
                  <div
                    className="absolute h-3 -top-1.5 touch-none"
                    style={{ left: '20%', right: '20%', cursor: 'ns-resize' }}
                    {...dragHandlers('n')}
                  />
                  <div
                    className="absolute h-3 -bottom-1.5 touch-none"
                    style={{ left: '20%', right: '20%', cursor: 'ns-resize' }}
                    {...dragHandlers('s')}
                  />
                  <div
                    className="absolute w-3 -left-1.5 touch-none"
                    style={{ top: '20%', bottom: '20%', cursor: 'ew-resize' }}
                    {...dragHandlers('w')}
                  />
                  <div
                    className="absolute w-3 -right-1.5 touch-none"
                    style={{ top: '20%', bottom: '20%', cursor: 'ew-resize' }}
                    {...dragHandlers('e')}
                  />
                </>
              )}
            </div>
          </>
        )}
      </div>

      <div className="space-y-3 bg-card p-4 rounded-lg border">
        {/* Seek bar */}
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

          {/* Loop range: highlighted band + draggable start/end markers */}
          {loopRange && duration > 0 && (
            <>
              <div
                className="absolute top-1/2 -translate-y-1/2 h-2 bg-primary/25 pointer-events-none"
                style={{
                  left: `${(loopRange.start / duration) * 100}%`,
                  width: `${((loopRange.end - loopRange.start) / duration) * 100}%`,
                }}
              />
              <div
                className="absolute top-1/2 w-3 h-5 -mt-2.5 -ml-1.5 bg-primary rounded-sm border-2 border-background touch-none"
                style={{
                  left: `${(loopRange.start / duration) * 100}%`,
                  cursor: onLoopRangeChange ? 'ew-resize' : undefined,
                }}
                title={`시작: ${formatTime(loopRange.start)}`}
                {...(onLoopRangeChange ? rangeDragHandlers('start') : {})}
              />
              <div
                className="absolute top-1/2 w-3 h-5 -mt-2.5 -ml-1.5 bg-primary rounded-sm border-2 border-background touch-none"
                style={{
                  left: `${(loopRange.end / duration) * 100}%`,
                  cursor: onLoopRangeChange ? 'ew-resize' : undefined,
                }}
                title={`종료: ${formatTime(loopRange.end)}`}
                {...(onLoopRangeChange ? rangeDragHandlers('end') : {})}
              />
            </>
          )}
        </div>

        {/* Time display */}
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={skipToStart}
            title="처음으로 이동 (Shift + ←)"
          >
            <SkipBack className="w-4 h-4" />
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={stepBackward}
            title="이전 프레임 (←)"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>

          <Button
            size="icon"
            onClick={togglePlay}
            title="재생/일시정지 (Space)"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={stepForward}
            title="다음 프레임 (→)"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>

          <Button
            variant="outline"
            size="icon"
            onClick={skipToEnd}
            title="끝으로 이동 (Shift + →)"
          >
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
