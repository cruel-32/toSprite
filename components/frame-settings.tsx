"use client"

import React from 'react'
import { DebouncedNumberInput } from '@/components/ui/debounced-number-input'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Button } from '@/components/ui/button'
import { LogIn } from 'lucide-react'
import { formatTime } from '@/lib/utils'
import type { FrameExtractSettings } from '@/lib/types'

interface FrameSettingsProps {
  settings: FrameExtractSettings
  duration: number
  currentTime: number
  isOperator?: boolean
  onSettingsChange: (settings: FrameExtractSettings) => void
  onSeekTo?: (time: number) => void
}

export function FrameSettings({
  settings,
  duration,
  currentTime,
  isOperator = false,
  onSettingsChange,
  onSeekTo
}: FrameSettingsProps) {
  const handleChange = (key: keyof FrameExtractSettings, value: number) => {
    onSettingsChange({ ...settings, [key]: value })
  }

  const setStartToCurrent = () => {
    handleChange('startTime', currentTime)
  }

  const setEndToCurrent = () => {
    handleChange('endTime', currentTime)
  }

  const rawEstimated = Math.ceil((settings.endTime - settings.startTime) * settings.fps)
  const estimatedFrames = settings.maxFrames > 0
    ? Math.min(settings.maxFrames, rawEstimated)
    : rawEstimated

  return (
    <div className="space-y-4">
      <h3 className="font-medium">프레임 추출 설정</h3>

      {/* Time Range */}
      <div className="space-y-4">
        <div className="flex items-end gap-4">
          <div className="flex-1 space-y-2">
            <Label htmlFor="start-time">시작 시간</Label>
            <div className="flex gap-2">
              <DebouncedNumberInput
                id="start-time"
                min={0}
                max={settings.endTime}
                step={0.01}
                value={settings.startTime}
                onCommit={value => handleChange('startTime', value)}
              />
              <button
                className="px-2 py-1 text-xs bg-secondary rounded hover:bg-secondary/80"
                onClick={setStartToCurrent}
              >
                현재 위치
              </button>
              {onSeekTo && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  title="시작 시간으로 이동"
                  onClick={() => onSeekTo(settings.startTime)}
                >
                  <LogIn className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{formatTime(settings.startTime)}</p>
          </div>
          <div className="flex-1 space-y-2">
            <Label htmlFor="end-time">종료 시간</Label>
            <div className="flex gap-2">
              <DebouncedNumberInput
                id="end-time"
                min={settings.startTime}
                max={duration}
                step={0.01}
                value={settings.endTime}
                onCommit={value => handleChange('endTime', value)}
              />
              <button
                className="px-2 py-1 text-xs bg-secondary rounded hover:bg-secondary/80"
                onClick={setEndToCurrent}
              >
                현재 위치
              </button>
              {onSeekTo && (
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  title="종료 시간으로 이동"
                  onClick={() => onSeekTo(settings.endTime)}
                >
                  <LogIn className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{formatTime(settings.endTime)}</p>
          </div>
        </div>

        <div className="text-sm text-muted-foreground">
          구간 길이: {formatTime(settings.endTime - settings.startTime)}
        </div>
      </div>

      {/* FPS Slider */}
      <div className="space-y-2">
        <div className="flex justify-between">
          <Label>초당 프레임 수 (FPS)</Label>
          <span className="text-sm font-medium">{settings.fps} FPS</span>
        </div>
        <Slider
          value={[settings.fps]}
          min={1}
          max={30}
          step={1}
          onValueChange={([value]) => handleChange('fps', value)}
        />
        <p className="text-xs text-muted-foreground">
          FPS가 높을수록 프레임이 많아지고, 움직임이 부드러워지지만 결과물 용량도 커져요
        </p>
      </div>

      {/* Max Frames */}
      <div className="space-y-2">
        <div className="flex justify-between items-center">
          <Label>최대 프레임 수</Label>
          <div className="flex items-center gap-2">
            {isOperator && (
              <label className="flex items-center gap-1 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.maxFrames === 0}
                  onChange={(e) => handleChange('maxFrames', e.target.checked ? 0 : 100)}
                />
                제한 없음
              </label>
            )}
            <span className="text-sm font-medium">
              {settings.maxFrames === 0 ? '제한 없음' : settings.maxFrames}
            </span>
          </div>
        </div>
        {settings.maxFrames > 0 && (
          <Slider
            value={[settings.maxFrames]}
            min={1}
            max={isOperator ? 5000 : 500}
            step={1}
            onValueChange={([value]) => handleChange('maxFrames', value)}
          />
        )}
        <p className="text-xs text-muted-foreground">
          추출할 프레임 수의 상한을 정해요
        </p>
      </div>

      {/* Estimated Output */}
      <div className="p-3 bg-muted rounded-lg">
        <p className="text-sm font-medium">예상 출력</p>
        <p className="text-lg font-bold text-primary">{estimatedFrames}개 프레임</p>
      </div>
    </div>
  )
}
