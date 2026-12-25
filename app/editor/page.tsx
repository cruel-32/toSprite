"use client"

import { useSearchParams, useRouter } from 'next/navigation'
import { useState, useCallback, useRef, useEffect, Suspense } from 'react'
import { VideoPlayer, type VideoPlayerHandle } from '@/components/video-player'
import { SpritePreview, type SequenceItem } from '@/components/sprite-preview'
import { CropSelector } from '@/components/crop-selector'
import { clampCrop } from '@/lib/crop'
import { FrameSettings } from '@/components/frame-settings'
import { OutputSettings, type SpriteOutputSettings } from '@/components/output-settings'
import { BackgroundRemoval } from '@/components/background-removal'
import { useOperatorAuth } from '@/components/operator-auth-provider'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Camera, Crop, Download, Film, Loader2, RefreshCw, Sparkles, Timer, Wand2 } from 'lucide-react'
import { formatTime } from '@/lib/utils'
import type { ChromaKeySettings, CropArea, FrameExtractSettings, TrimVideoFormat } from '@/lib/types'

function EditorContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const { isOperator } = useOperatorAuth()
  const videoId = searchParams.get('videoId')

  const [videoDimensions, setVideoDimensions] = useState({ width: 1920, height: 1080 })
  const [duration, setDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)

  const [cropEnabled, setCropEnabled] = useState(false)
  const [cropLockAspectRatio, setCropLockAspectRatio] = useState(false)
  const [crop, setCrop] = useState<CropArea>({
    x: 0,
    y: 0,
    width: videoDimensions.width,
    height: videoDimensions.height
  })
  const cropArea = cropEnabled ? crop : null
  const [frameSettings, setFrameSettings] = useState<FrameExtractSettings>({
    startTime: 0,
    endTime: 0,
    fps: 10,
    maxFrames: 100
  })
  const [outputSettings, setOutputSettings] = useState<SpriteOutputSettings>({
    format: 'sprite',
    spriteColumns: 5,
    spriteRows: 0, // 0 = auto-calculate
    imageFormat: 'png',
    quality: 85
  })
  const [removeBackground, setRemoveBackground] = useState(false)
  const [backgroundRemovalMode, setBackgroundRemovalMode] = useState<'ai' | 'chromakey'>('ai')
  const [backgroundRemovalStrength, setBackgroundRemovalStrength] = useState(30)
  const [chromaKey, setChromaKey] = useState<ChromaKeySettings>({
    color: '#00FF00',
    similarity: 0.20,
    blend: 0.08
  })
  const videoPlayerRef = useRef<VideoPlayerHandle>(null)
  // Whether frameSettings.endTime should keep following the video's total
  // length, or the user has pinned a custom sub-range. Plain state (not a ref
  // mutated inside a setState updater) so it stays a pure update — React 18
  // Strict Mode double-invokes updaters in dev, which breaks self-referential
  // ref mutations done from inside one.
  const [autoTrackEndTime, setAutoTrackEndTime] = useState(true)

  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)

  const [downloadingFrame, setDownloadingFrame] = useState(false)
  const [frameDownloadError, setFrameDownloadError] = useState<string | null>(null)
  const [sourceFormat, setSourceFormat] = useState<'video' | 'gif' | null>(null)
  const [trimFormat, setTrimFormat] = useState<TrimVideoFormat>('mp4')
  const [trimPopoverOpen, setTrimPopoverOpen] = useState(false)
  const [downloadingVideo, setDownloadingVideo] = useState(false)
  const [videoDownloadError, setVideoDownloadError] = useState<string | null>(null)

  useEffect(() => {
    if (!videoId) {
      setSourceFormat(null)
      return
    }
    let cancelled = false
    fetch(`/api/upload/${videoId}`, { method: 'HEAD' })
      .then((res) => {
        if (cancelled || !res.ok) return
        const format = res.headers.get('X-Source-Format')
        if (format === 'video' || format === 'gif') {
          setSourceFormat(format)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [videoId])

  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [frameUrls, setFrameUrls] = useState<string[]>([])
  const [sequenceItems, setSequenceItems] = useState<SequenceItem[]>([])
  // Snapshot of the settings that produced the current preview, so we can warn
  // if crop/frame-range/background-removal settings drift afterward instead of
  // silently generating a final result that doesn't match what was previewed.
  const previewSettingsKeyRef = useRef<string | null>(null)

  const handleVideoLoad = useCallback((width: number, height: number) => {
    setVideoDimensions({ width, height })
    setCrop({ x: 0, y: 0, width, height })
  }, [])

  const handleCropReset = useCallback(() => {
    setCrop({ x: 0, y: 0, width: videoDimensions.width, height: videoDimensions.height })
  }, [videoDimensions])

  const handleCropEnabledChange = useCallback((enabled: boolean) => {
    setCropEnabled(enabled)
    if (enabled) {
      setCrop({ x: 0, y: 0, width: videoDimensions.width, height: videoDimensions.height })
    }
  }, [videoDimensions])

  const handleCropChange = useCallback((next: CropArea) => {
    setCrop(clampCrop(next, videoDimensions.width, videoDimensions.height))
  }, [videoDimensions])

  const handleDurationChange = useCallback((dur: number) => {
    setDuration(dur)
    if (autoTrackEndTime) {
      setFrameSettings(prev => ({ ...prev, endTime: dur }))
    }
  }, [autoTrackEndTime])

  // Any user-driven change to frame settings decides whether endTime should keep
  // auto-following the video duration: it does as long as it's pinned to the
  // full length, and stops the moment the user sets a custom sub-range.
  const handleFrameSettingsChange = useCallback((next: FrameExtractSettings) => {
    setAutoTrackEndTime(next.endTime === duration)
    setFrameSettings(next)
  }, [duration])

  // Dragging the in/out markers directly on the seek bar goes through the same
  // path as editing the start/end time fields in the settings popover.
  const handleRangeChange = useCallback((patch: { startTime?: number; endTime?: number }) => {
    handleFrameSettingsChange({ ...frameSettings, ...patch })
  }, [frameSettings, handleFrameSettingsChange])

  const handleTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time)
  }, [])

  const handleCaptureFrame = useCallback(() => {
    return videoPlayerRef.current?.captureFrame(cropArea) ?? null
  }, [cropArea])

  const handleSeekTo = useCallback((time: number) => {
    videoPlayerRef.current?.seekTo(time)
  }, [])

  const handleDownloadCurrentFrame = useCallback(async () => {
    const canvas = handleCaptureFrame()
    if (!canvas) {
      setFrameDownloadError('먼저 비디오 프레임을 불러와주세요.')
      return
    }

    setDownloadingFrame(true)
    setFrameDownloadError(null)

    try {
      let blob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('프레임 캡처에 실패했어요'))), 'image/png')
      })

      // Runs the same server-side pipeline real generation uses (ffmpeg
      // chromakey/despill, or the server AI model), so the downloaded frame
      // matches what generation actually produces.
      if (removeBackground) {
        const formData = new FormData()
        formData.append('frame', blob, 'frame.png')
        formData.append('mode', backgroundRemovalMode)
        if (backgroundRemovalMode === 'chromakey') {
          formData.append('chromaKey', JSON.stringify(chromaKey))
        } else {
          formData.append('strength', String(backgroundRemovalStrength))
        }
        const response = await fetch('/api/remove-background-frame', { method: 'POST', body: formData })
        if (!response.ok) {
          const data = await response.json().catch(() => null)
          throw new Error(data?.error || '배경 제거에 실패했어요')
        }
        blob = await response.blob()
      }

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `frame-${currentTime.toFixed(2)}s${removeBackground ? '-transparent' : ''}.png`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setFrameDownloadError(err instanceof Error ? err.message : '프레임 다운로드에 실패했어요')
    } finally {
      setDownloadingFrame(false)
    }
  }, [handleCaptureFrame, removeBackground, backgroundRemovalMode, backgroundRemovalStrength, chromaKey, currentTime])

  const handleDownloadTrimmedVideo = useCallback(async () => {
    if (!videoId) return
    if (frameSettings.endTime <= frameSettings.startTime) {
      setVideoDownloadError('종료 시간은 시작 시간보다 커야 해요.')
      return
    }

    setDownloadingVideo(true)
    setVideoDownloadError(null)

    try {
      const response = await fetch('/api/trim-video', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoId,
          startTime: frameSettings.startTime,
          endTime: frameSettings.endTime,
          format: trimFormat,
          crop: cropArea,
        }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || '비디오 구간 다운로드에 실패했어요')
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `video-${frameSettings.startTime.toFixed(2)}s-${frameSettings.endTime.toFixed(2)}s.${trimFormat}`
      link.click()
      URL.revokeObjectURL(url)
      setTrimPopoverOpen(false)
    } catch (err) {
      setVideoDownloadError(err instanceof Error ? err.message : '비디오 구간 다운로드에 실패했어요')
    } finally {
      setDownloadingVideo(false)
    }
  }, [videoId, frameSettings.startTime, frameSettings.endTime, trimFormat, cropArea])

  // Once a preview exists, the frames the user has added/removed/duplicated
  // there are what actually gets generated — not the raw fps*duration estimate.
  const rawEstimatedFrames = Math.ceil((frameSettings.endTime - frameSettings.startTime) * frameSettings.fps)
  const estimatedFrames = previewId
    ? sequenceItems.length
    : frameSettings.maxFrames > 0
      ? Math.min(frameSettings.maxFrames, rawEstimatedFrames)
      : rawEstimatedFrames

  const settingsKey = JSON.stringify({ cropArea, frameSettings, removeBackground, backgroundRemovalMode, backgroundRemovalStrength, chromaKey })
  const isPreviewStale = previewId !== null && previewSettingsKeyRef.current !== settingsKey

  const handleGeneratePreview = useCallback(async () => {
    if (!videoId) return

    setPreviewLoading(true)
    setPreviewError(null)

    try {
      const response = await fetch('/api/preview', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoId,
          crop: cropArea,
          frameSettings,
          removeBackground,
          backgroundRemovalMode,
          backgroundRemovalStrength,
          chromaKey,
        }),
      })

      const data = await response.json()

      if (data.success) {
        setPreviewId(data.previewId)
        setFrameUrls(data.frameUrls)
        setSequenceItems(data.frameUrls.map((_: string, i: number) => ({
          id: crypto.randomUUID(),
          frameIndex: i,
          offsetX: 0,
          offsetY: 0,
        })))
        previewSettingsKeyRef.current = settingsKey
      } else {
        setPreviewError(data.error || '미리보기 생성에 실패했어요')
      }
    } catch (err) {
      setPreviewError('미리보기 생성에 실패했어요. 다시 시도해주세요.')
    } finally {
      setPreviewLoading(false)
    }
  }, [videoId, cropArea, frameSettings, removeBackground, backgroundRemovalMode, backgroundRemovalStrength, chromaKey, settingsKey])

  const handleProcess = async () => {
    if (!videoId) return

    setProcessing(true)
    setProgress(0)
    setError(null)
    setDownloadUrl(null)

    try {
      const response = await fetch('/api/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          videoId,
          crop: cropArea,
          frameSettings,
          outputOptions: {
            ...outputSettings,
            removeBackground,
            backgroundRemovalMode,
            backgroundRemovalStrength,
            chromaKey,
          },
          ...(previewId ? {
            previewId,
            frameSequence: sequenceItems.map(({ frameIndex, offsetX, offsetY }) => ({ frameIndex, offsetX, offsetY })),
          } : {}),
        }),
      })

      const data = await response.json()

      if (data.success) {
        setDownloadUrl(`/api/download/${data.downloadId}`)
        setProgress(100)
        // Keep the preview (frames, order, offsets) around after generating —
        // the server no longer deletes it, so it's still valid to look at,
        // tweak further, and regenerate from.
      } else {
        setError(data.error || '처리에 실패했어요')
      }
    } catch (err) {
      setError('처리에 실패했어요. 다시 시도해주세요.')
    } finally {
      setProcessing(false)
    }
  }

  if (!videoId) {
    return (
      <div className="container mx-auto py-12 px-4 text-center">
        <h1 className="text-2xl font-bold mb-4">선택된 비디오가 없어요</h1>
        <Button onClick={() => router.push('/')}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          업로드 화면으로 돌아가기
        </Button>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="flex items-center gap-4 mb-8">
        <Button variant="ghost" size="sm" onClick={() => router.push('/')}>
          <ArrowLeft className="w-4 h-4 mr-2" />
          뒤로
        </Button>
        <h1 className="text-2xl font-bold">비디오 에디터</h1>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Left Column - Player */}
        <div className="space-y-6">
          {/* Toolbar: tool buttons above the video, each opening a small popup to edit its settings */}
          <div className="flex items-center gap-2 p-2 border rounded-lg bg-card">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  title="프레임 추출 설정"
                >
                  <Timer className="w-4 h-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[26rem]">
                <FrameSettings
                  settings={frameSettings}
                  duration={duration}
                  currentTime={currentTime}
                  isOperator={isOperator}
                  onSettingsChange={handleFrameSettingsChange}
                  onSeekTo={handleSeekTo}
                />
              </PopoverContent>
            </Popover>

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={cropEnabled ? "default" : "outline"}
                  size="icon"
                  title="크롭"
                >
                  <Crop className="w-4 h-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start">
                <CropSelector
                  videoWidth={videoDimensions.width}
                  videoHeight={videoDimensions.height}
                  crop={crop}
                  enabled={cropEnabled}
                  lockAspectRatio={cropLockAspectRatio}
                  onCropChange={handleCropChange}
                  onEnabledChange={handleCropEnabledChange}
                  onLockAspectRatioChange={setCropLockAspectRatio}
                  onReset={handleCropReset}
                />
              </PopoverContent>
            </Popover>

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant={removeBackground ? "default" : "outline"}
                  size="icon"
                  title="배경 제거"
                >
                  <Wand2 className="w-4 h-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto max-w-[min(95vw,42rem)]">
                <BackgroundRemoval
                  enabled={removeBackground}
                  onEnabledChange={setRemoveBackground}
                  mode={backgroundRemovalMode}
                  onModeChange={setBackgroundRemovalMode}
                  strength={backgroundRemovalStrength}
                  onStrengthChange={setBackgroundRemovalStrength}
                  chromaKey={chromaKey}
                  onChromaKeyChange={setChromaKey}
                  onCaptureFrame={handleCaptureFrame}
                />
              </PopoverContent>
            </Popover>

            <div className="w-px h-6 bg-border mx-1" />

            <Button
              variant="outline"
              size="icon"
              title="현재 프레임 다운로드"
              onClick={handleDownloadCurrentFrame}
              disabled={downloadingFrame}
            >
              {downloadingFrame ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
              )}
            </Button>

            {sourceFormat === 'video' && (
              <Popover open={trimPopoverOpen} onOpenChange={setTrimPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    title="현재 기간 비디오 다운로드"
                    aria-label="현재 기간 비디오 다운로드"
                    disabled={downloadingVideo}
                  >
                    {downloadingVideo ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Film className="w-4 h-4" />
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-72 space-y-3">
                  <div className="space-y-1">
                    <h3 className="font-medium text-sm">현재 기간 비디오 다운로드</h3>
                    <p className="text-xs text-muted-foreground">
                      구간: {formatTime(frameSettings.startTime)} ~ {formatTime(frameSettings.endTime)} ({formatTime(Math.max(0, frameSettings.endTime - frameSettings.startTime))})
                    </p>
                    {cropArea && (
                      <p className="text-xs text-muted-foreground">
                        크롭 적용: {Math.round(cropArea.width)} × {Math.round(cropArea.height)}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="trim-video-format">출력 포맷</Label>
                    <Select
                      value={trimFormat}
                      onValueChange={(value) => setTrimFormat(value as TrimVideoFormat)}
                      disabled={downloadingVideo}
                    >
                      <SelectTrigger id="trim-video-format">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="mp4">MP4 (기본 · 높은 호환성)</SelectItem>
                        <SelectItem value="webm">WebM (웹 최적화 · 작은 용량)</SelectItem>
                        <SelectItem value="mov">MOV (macOS · 편집 프로그램)</SelectItem>
                        <SelectItem value="gif">GIF (움직이는 이미지)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {videoDownloadError && (
                    <div className="p-2 bg-destructive/10 border border-destructive/20 rounded-md">
                      <p className="text-xs text-destructive">{videoDownloadError}</p>
                    </div>
                  )}

                  <Button
                    className="w-full"
                    onClick={handleDownloadTrimmedVideo}
                    disabled={downloadingVideo || duration <= 0 || frameSettings.endTime <= frameSettings.startTime}
                  >
                    {downloadingVideo ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        변환 중...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 mr-2" />
                        {trimFormat.toUpperCase()} 다운로드
                      </>
                    )}
                  </Button>
                </PopoverContent>
              </Popover>
            )}
          </div>

          <VideoPlayer
            ref={videoPlayerRef}
            videoId={videoId}
            cropArea={cropArea}
            lockAspectRatio={cropLockAspectRatio}
            onCropChange={cropEnabled ? handleCropChange : undefined}
            onTimeUpdate={handleTimeUpdate}
            onDurationChange={handleDurationChange}
            onVideoLoad={handleVideoLoad}
            startTime={frameSettings.startTime}
            endTime={frameSettings.endTime}
            onRangeChange={handleRangeChange}
          />

          <div className="space-y-3 p-4 border rounded-lg bg-card">
            <div className="flex items-center justify-between">
              <h3 className="font-medium">스프라이트 미리보기</h3>
              <Button
                variant="outline"
                size="sm"
                onClick={handleGeneratePreview}
                disabled={previewLoading}
              >
                {previewLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    생성 중...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 mr-2" />
                    {previewId ? '미리보기 다시 생성' : '미리보기 생성'}
                  </>
                )}
              </Button>
            </div>

            {previewError && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
                <p className="text-sm text-destructive">{previewError}</p>
              </div>
            )}

            {isPreviewStale && (
              <div className="p-2 bg-yellow-500/10 border border-yellow-500/20 rounded-md">
                <p className="text-xs text-yellow-700 dark:text-yellow-400">
                  설정이 바뀌었어요. 최신 설정을 반영하려면 미리보기를 다시 생성해주세요.
                </p>
              </div>
            )}

            {previewId ? (
              <SpritePreview
                frameUrls={frameUrls}
                items={sequenceItems}
                onItemsChange={setSequenceItems}
                fps={frameSettings.fps}
              />
            ) : (
              !previewLoading && (
                <p className="text-xs text-muted-foreground">
                  미리보기를 생성하면 프레임을 드래그로 재배열하고 재생해볼 수 있어요. 이 순서대로 최종 결과물이 만들어져요.
                </p>
              )
            )}
          </div>

          {frameDownloadError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-sm text-destructive">{frameDownloadError}</p>
            </div>
          )}

          {videoDownloadError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-sm text-destructive">{videoDownloadError}</p>
            </div>
          )}
        </div>

        {/* Right Column - Settings */}
        <div className="space-y-6">
          <OutputSettings
            estimatedFrames={estimatedFrames}
            removeBackground={removeBackground}
            onSettingsChange={setOutputSettings}
          />

          {/* Process Button */}
          <Card>
            <CardHeader>
              <CardTitle>생성하기</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {error && (
                <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
                  <p className="text-sm text-destructive">{error}</p>
                </div>
              )}

              {processing && (
                <div className="space-y-2">
                  <Progress value={progress} />
                  <p className="text-sm text-center text-muted-foreground">
                    처리 중입니다... 잠시만 기다려주세요
                  </p>
                </div>
              )}

              {downloadUrl && (
                <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-md text-center space-y-3">
                  <p className="text-sm text-green-700 dark:text-green-400">
                    생성이 완료됐어요!
                  </p>

                  {outputSettings.format === 'sprite' ? (
                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="새 탭에서 원본 크기로 보기"
                      className="block rounded-md border overflow-hidden bg-transparency-grid max-h-80 overflow-y-auto cursor-zoom-in"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={downloadUrl} alt="생성된 스프라이트 시트 미리보기" className="w-full h-auto" />
                    </a>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      ZIP 파일은 화면에서 미리보기가 되지 않아요. 다운로드해서 확인해주세요.
                    </p>
                  )}

                  <div className="flex items-center justify-center gap-2">
                    <Button asChild>
                      <a href={downloadUrl} download>
                        <Download className="w-4 h-4 mr-2" />
                        결과 다운로드
                      </a>
                    </Button>
                    <Button variant="outline" onClick={handleProcess} disabled={processing}>
                      <RefreshCw className="w-4 h-4 mr-2" />
                      다시 생성
                    </Button>
                  </div>
                </div>
              )}

              {!downloadUrl && (
                <Button
                  className="w-full"
                  size="lg"
                  onClick={handleProcess}
                  disabled={processing}
                >
                  {processing ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      처리 중...
                    </>
                  ) : (
                    <>
                      {outputSettings.format === 'sprite' ? '스프라이트 시트 생성' : 'ZIP 압축파일 생성'}
                    </>
                  )}
                </Button>
              )}

              <p className="text-xs text-center text-muted-foreground">
                예상 프레임 수: {estimatedFrames}개
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

export default function EditorPage() {
  return (
    <Suspense fallback={
      <div className="container mx-auto py-12 px-4 text-center">
        <Loader2 className="w-8 h-8 animate-spin mx-auto" />
        <p className="mt-4 text-muted-foreground">에디터를 불러오는 중...</p>
      </div>
    }>
      <EditorContent />
    </Suspense>
  )
}
