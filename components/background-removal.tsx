"use client"

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'
import { Loader2, Sparkles, Wand2 } from 'lucide-react'
import { applyAlphaStrengthToBlob } from '@/lib/alpha-client'
import { applyChromaKeyToBlob } from '@/lib/chroma-client'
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

      let outputBlob: Blob
      if (mode === 'chromakey') {
        outputBlob = await applyChromaKeyToBlob(sourceBlob, chromaKey)
      } else {
        // Loaded on demand: the model/WASM assets are sizable and browser-only.
        const { removeBackground } = await import('@imgly/background-removal')
        const rawResult = await removeBackground(sourceBlob)
        outputBlob = await applyAlphaStrengthToBlob(rawResult, strength)
      }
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
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground text-center">적용 전</p>
                <div className="aspect-video rounded-md border overflow-hidden bg-black">
                  {originalUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={originalUrl} alt="원본 프레임" className="w-full h-full object-contain" />
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground text-center flex items-center justify-center gap-1">
                  <Sparkles className="w-3 h-3" /> 적용 후
                </p>
                <div className="aspect-video rounded-md border overflow-hidden bg-transparency-grid">
                  {resultUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={resultUrl} alt="배경이 제거된 프레임" className="w-full h-full object-contain" />
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
