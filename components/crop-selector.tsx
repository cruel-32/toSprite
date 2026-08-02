"use client"

import React from 'react'
import { Button } from '@/components/ui/button'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'
import { Label } from '@/components/ui/label'
import { Lock, Unlock, RotateCcw } from 'lucide-react'
import type { CropArea } from '@/lib/types'
import { applyCropPatch } from '@/lib/crop'

interface CropSelectorProps {
  videoWidth: number
  videoHeight: number
  crop: CropArea
  enabled: boolean
  lockAspectRatio: boolean
  onCropChange: (crop: CropArea) => void
  onEnabledChange: (enabled: boolean) => void
  onLockAspectRatioChange: (locked: boolean) => void
  onReset: () => void
}

export function CropSelector({
  videoWidth,
  videoHeight,
  crop,
  enabled,
  lockAspectRatio,
  onCropChange,
  onEnabledChange,
  onLockAspectRatioChange,
  onReset
}: CropSelectorProps) {
  const handlePatch = (patch: Partial<CropArea>) => {
    onCropChange(applyCropPatch(crop, patch, videoWidth, videoHeight, lockAspectRatio))
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">크롭 설정</h3>
        <Button
          variant={enabled ? "default" : "outline"}
          size="sm"
          onClick={() => onEnabledChange(!enabled)}
        >
          크롭 {enabled ? "끄기" : "켜기"}
        </Button>
      </div>

      {enabled && (
        <>
          <p className="text-xs text-muted-foreground -mt-2">
            비디오 위 가이드를 직접 드래그하거나, 아래 숫자로 세밀하게 조정하세요.
          </p>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="crop-x">X 위치</Label>
              <DebouncedNumberInput
                id="crop-x"
                value={crop.x}
                step={1}
                onCommit={value => handlePatch({ x: Math.round(value) })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="crop-y">Y 위치</Label>
              <DebouncedNumberInput
                id="crop-y"
                value={crop.y}
                step={1}
                onCommit={value => handlePatch({ y: Math.round(value) })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="crop-width">너비</Label>
              <DebouncedNumberInput
                id="crop-width"
                value={crop.width}
                step={1}
                onCommit={value => handlePatch({ width: Math.round(value) })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="crop-height">높이</Label>
              <DebouncedNumberInput
                id="crop-height"
                value={crop.height}
                step={1}
                onCommit={value => handlePatch({ height: Math.round(value) })}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onLockAspectRatioChange(!lockAspectRatio)}
            >
              {lockAspectRatio ? (
                <Lock className="w-4 h-4 mr-2" />
              ) : (
                <Unlock className="w-4 h-4 mr-2" />
              )}
              종횡비 {lockAspectRatio ? "잠금 해제" : "고정"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onReset}
            >
              <RotateCcw className="w-4 h-4 mr-2" />
              초기화
            </Button>
          </div>

          <div className="text-sm text-muted-foreground">
            원본: {videoWidth} × {videoHeight} | 크롭: {crop.width} × {crop.height}
          </div>
        </>
      )}
    </div>
  )
}
