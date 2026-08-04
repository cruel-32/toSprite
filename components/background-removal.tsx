"use client"

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'
import { Loader2, Minus, Plus, Sparkles, Wand2 } from 'lucide-react'
import type { ChromaKeySettings } from '@/lib/types'

type BackgroundRemovalMode = 'ai' | 'chromakey'

interface BackgroundRemovalProps {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  mode: BackgroundRemovalMode
  onModeChange: (mode: BackgroundRemovalMode) => void
  strength: number
  onStrengthChange: (strength: number) => void
  chromaKey: ChromaKeySettings
  onChromaKeyChange: (settings: ChromaKeySettings) => void
  onCaptureFrame: () => HTMLCanvasElement | null
  disabled?: boolean
}

const COLOR_PRESETS: { label: string; value: string }[] = [
  { label: '초록', value: '#00FF00' },
  { label: '파랑', value: '#0000FF' },
]

// Zoom presets for the result preview. 1 (100%) shows the frame at its
// actual pixel size, per the user's request that it never start out smaller
// than that.
const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3, 4]
const DEFAULT_ZOOM_INDEX = ZOOM_STEPS.indexOf(1)

// Swappable backdrops behind the (transparent) result, so over-aggressive
// removal settings that eat into the subject are easy to spot against a
// contrasting color instead of only the checkerboard pattern.
const BG_PRESETS: { label: string; value: string }[] = [
  { label: '격자무늬', value: 'checkerboard' },
  { label: '흰색', value: '#FFFFFF' },
  { label: '검정', value: '#000000' },
  { label: '빨강', value: '#FF0000' },
]

export function BackgroundRemoval({
  enabled,
  onEnabledChange,
  mode,
  onModeChange,
  strength,
  onStrengthChange,
  chromaKey,
  onChromaKeyChange,
  onCaptureFrame,
  disabled
}: BackgroundRemovalProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [originalUrl, setOriginalUrl] = useState<string | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [resultNaturalSize, setResultNaturalSize] = useState<{ width: number; height: number } | null>(null)
  const [zoomIndex, setZoomIndex] = useState(DEFAULT_ZOOM_INDEX)
  const [previewBg, setPreviewBg] = useState<string>('checkerboard')
  const zoom = ZOOM_STEPS[zoomIndex]
  const urlsRef = useRef<string[]>([])

  // Revoke object URLs on unmount / before creating new ones to avoid leaks
  useEffect(() => {
    return () => {
      urlsRef.current.forEach(url => URL.revokeObjectURL(url))
    }
  }, [])

  const trackUrl = (url: string) => {
    urlsRef.current.push(url)
    return url
  }

  const handlePreview = useCallback(async () => {
    const canvas = onCaptureFrame()
    if (!canvas) {
      setError('먼저 비디오 프레임을 불러와주세요.')
      return
    }

    setLoading(true)
    setError(null)

    try {
      setOriginalUrl(trackUrl(canvas.toDataURL('image/png')))

      const sourceBlob: Blob = await new Promise((resolve, reject) => {
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('프레임 캡처에 실패했어요'))), 'image/png')
      })

      // Runs the exact same server-side pipeline that real generation uses
      // (ffmpeg chromakey/despill, or the server AI model) instead of a
      // separate browser-only approximation, so this preview is an accurate
      // prediction of the actual output.
      const formData = new FormData()
      formData.append('frame', sourceBlob, 'frame.png')
      formData.append('mode', mode)
      if (mode === 'chromakey') {
        formData.append('chromaKey', JSON.stringify(chromaKey))
      } else {
        formData.append('strength', String(strength))
      }

      const response = await fetch('/api/remove-background-frame', { method: 'POST', body: formData })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || '배경 제거 미리보기에 실패했어요')
      }
      const outputBlob = await response.blob()
      setResultNaturalSize(null)
      setResultUrl(trackUrl(URL.createObjectURL(outputBlob)))
    } catch (err) {
      setError(err instanceof Error ? err.message : '배경 제거 미리보기에 실패했어요')
    } finally {
      setLoading(false)
    }
  }, [onCaptureFrame, mode, strength, chromaKey])

  const toggleEnabled = () => {
    const next = !enabled
    onEnabledChange(next)
    if (!next) {
      setOriginalUrl(null)
      setResultUrl(null)
      setResultNaturalSize(null)
      setZoomIndex(DEFAULT_ZOOM_INDEX)
      setPreviewBg('checkerboard')
      setError(null)
    }
  }

  const handleChromaKeyPatch = (patch: Partial<ChromaKeySettings>) => {
    onChromaKeyChange({ ...chromaKey, ...patch })
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">배경 제거</h3>
        <Button
          variant={enabled ? "default" : "outline"}
          size="sm"
          onClick={toggleEnabled}
          disabled={disabled}
        >
          {enabled ? "끄기" : "켜기"}
        </Button>
      </div>

      {enabled && (
        <>
          <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
            <button
              className={`flex-1 text-sm py-1.5 rounded-md transition-colors ${mode === 'ai' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
              onClick={() => onModeChange('ai')}
            >
              AI (배경 무관)
            </button>
            <button
              className={`flex-1 text-sm py-1.5 rounded-md transition-colors ${mode === 'chromakey' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
              onClick={() => onModeChange('chromakey')}
            >
              크로마키
            </button>
          </div>

          {mode === 'ai' ? (
            <>
              <p className="text-xs text-muted-foreground">
                배경을 인식해서 투명하게 만들어요. 출력은 PNG로 고정돼요.
                처음 실행할 땐 AI 모델을 내려받느라 시간이 조금 걸릴 수 있어요.
              </p>

              <div className="space-y-2">
                <div className="flex justify-between">
                  <Label>제거 강도</Label>
                  <span className="text-sm font-medium">{strength}%</span>
                </div>
                <Slider
                  value={[strength]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={([value]) => onStrengthChange(value)}
                />
                <p className="text-xs text-muted-foreground">
                  높일수록 흐릿하게 남은 배경 잔여물을 더 확실히 지워요. 대신 머리카락 같은 부드러운 경계는 뭉개질 수 있어요.
                  값을 바꾼 뒤엔 미리보기를 다시 눌러 확인하세요.
                </p>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                단색 배경(그린/블루스크린)을 색상 기준으로 제거하고, 남은 부분에 색이 번진 것도 억제해요.
                AI 모드보다 머리카락 같은 섬세한 경계를 훨씬 잘 살려줘요.
              </p>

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
                <p className="text-xs text-muted-foreground">
                  픽셀이 키 색상과 얼마나 비슷해야 지워질지 정해요. 초록색이 남아있다면 값을 올려보세요.
                  단, 너무 높이면 피사체까지 같이 지워질 수 있어요.
                </p>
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
                <p className="text-xs text-muted-foreground">
                  잘린 경계를 부드럽게 만들어요 (머리카락 올이 뚝뚝 끊기지 않고 자연스럽게 이어지도록 도와줘요).
                </p>
              </div>
            </>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handlePreview}
            disabled={loading || disabled}
          >
            {loading ? (
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            ) : (
              <Wand2 className="w-4 h-4 mr-2" />
            )}
            {loading ? '미리보기 처리 중...' : '현재 프레임 미리보기'}
          </Button>

          {error && (
            <div className="p-2 bg-destructive/10 border border-destructive/20 rounded-md">
              <p className="text-xs text-destructive">{error}</p>
            </div>
          )}

          {(originalUrl || resultUrl) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs text-muted-foreground flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> 적용 후 (원본 크기 · 확대 가능)
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => setZoomIndex(i => Math.max(0, i - 1))}
                    disabled={zoomIndex === 0}
                    title="축소"
                  >
                    <Minus className="w-3 h-3" />
                  </Button>
                  <span className="text-xs w-11 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => setZoomIndex(i => Math.min(ZOOM_STEPS.length - 1, i + 1))}
                    disabled={zoomIndex === ZOOM_STEPS.length - 1}
                    title="확대"
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-muted-foreground mr-0.5">배경:</span>
                {BG_PRESETS.map(preset => (
                  <button
                    key={preset.value}
                    className={`h-6 px-2 text-xs rounded border flex items-center gap-1 ${
                      previewBg === preset.value ? 'border-primary ring-1 ring-primary' : 'border-input'
                    }`}
                    onClick={() => setPreviewBg(preset.value)}
                    title={preset.value === 'checkerboard' ? '투명 배경 그대로 보기' : `${preset.label} 배경을 임시로 깔아서 확인`}
                  >
                    <span
                      className={`inline-block w-3 h-3 rounded-sm border ${preset.value === 'checkerboard' ? 'bg-transparency-grid' : ''}`}
                      style={preset.value === 'checkerboard' ? undefined : { backgroundColor: preset.value }}
                    />
                    {preset.label}
                  </button>
                ))}
                <input
                  type="color"
                  value={previewBg === 'checkerboard' ? '#ffffff' : previewBg}
                  onChange={e => setPreviewBg(e.target.value)}
                  className="h-6 w-8 rounded border border-input cursor-pointer bg-background"
                  title="원하는 배경색을 직접 골라서, 값을 너무 세게 줬을 때 이미지가 예기치 않게 지워지는 부분이 있는지 확인해보세요"
                />
              </div>

              <div
                className={`rounded-md border overflow-auto ${previewBg === 'checkerboard' ? 'bg-transparency-grid' : ''}`}
                style={{
                  maxHeight: '55vh',
                  backgroundColor: previewBg === 'checkerboard' ? undefined : previewBg,
                }}
              >
                {resultUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resultUrl}
                    alt="배경이 제거된 프레임"
                    onLoad={e => {
                      const img = e.currentTarget
                      setResultNaturalSize({ width: img.naturalWidth, height: img.naturalHeight })
                    }}
                    style={
                      resultNaturalSize
                        // maxWidth: 'none' overrides Tailwind's preflight `img { max-width: 100% }` —
                        // without it, zooming in gets silently clamped back down to the container's
                        // current width instead of overflowing into the scrollable area.
                        ? { display: 'block', maxWidth: 'none', width: resultNaturalSize.width * zoom, height: resultNaturalSize.height * zoom }
                        : { display: 'block', maxWidth: '100%' }
                    }
                  />
                ) : (
                  <div className="aspect-video flex items-center justify-center text-xs text-muted-foreground">
                    결과 없음
                  </div>
                )}
              </div>

              {originalUrl && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-muted-foreground select-none">적용 전 원본 보기</summary>
                  <div className="mt-1 aspect-video max-w-[12rem] rounded-md border overflow-hidden bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={originalUrl} alt="원본 프레임" className="w-full h-full object-contain" />
                  </div>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
