"use client"

import { useSearchParams, useRouter } from 'next/navigation'
import { useState, useCallback, useRef, Suspense } from 'react'
import { VideoPlayer, type VideoPlayerHandle } from '@/components/video-player'
import { CropSelector } from '@/components/crop-selector'
import { clampCrop } from '@/lib/crop'
import { FrameSettings } from '@/components/frame-settings'
import { OutputSettings, type SpriteOutputSettings } from '@/components/output-settings'
import { BackgroundRemoval } from '@/components/background-removal'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { applyAlphaStrengthToBlob } from '@/lib/alpha-client'
import { applyChromaKeyToBlob } from '@/lib/chroma-client'
import { ArrowLeft, Camera, Crop, Download, Loader2, RefreshCw, Timer, Wand2 } from 'lucide-react'
import type { ChromaKeySettings, CropArea, FrameExtractSettings } from '@/lib/types'

function EditorContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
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

      // Match what's currently previewed: apply the same background removal in the download.
      if (removeBackground) {
        if (backgroundRemovalMode === 'chromakey') {
          blob = await applyChromaKeyToBlob(blob, chromaKey)
        } else {
          const { removeBackground: removeBg } = await import('@imgly/background-removal')
          blob = await removeBg(blob)
          blob = await applyAlphaStrengthToBlob(blob, backgroundRemovalStrength)
        }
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

  const estimatedFrames = Math.min(
    frameSettings.maxFrames,
    Math.ceil((frameSettings.endTime - frameSettings.startTime) * frameSettings.fps)
  )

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
        }),
      })

      const data = await response.json()

      if (data.success) {
        setDownloadUrl(`/api/download/${data.downloadId}`)
        setProgress(100)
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
              <PopoverContent align="start" className="w-[26rem]">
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

          {frameDownloadError && (
            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-sm text-destructive">{frameDownloadError}</p>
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
