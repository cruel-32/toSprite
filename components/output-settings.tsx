"use client"

import React, { useState, useEffect } from 'react'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { OutputOptions } from '@/lib/types'

export type SpriteOutputSettings = Omit<
  OutputOptions,
  'removeBackground' | 'backgroundRemovalMode' | 'backgroundRemovalStrength' | 'chromaKey'
>

interface OutputSettingsProps {
  estimatedFrames: number
  removeBackground: boolean
  onSettingsChange: (settings: SpriteOutputSettings) => void
}

export function OutputSettings({
  estimatedFrames,
  removeBackground,
  onSettingsChange
}: OutputSettingsProps) {
  const [settings, setSettings] = useState<SpriteOutputSettings>({
    format: 'sprite',
    spriteColumns: 5,
    spriteRows: 0, // 0 means auto-calculate
    imageFormat: 'png',
    quality: 85
  })

  useEffect(() => {
    onSettingsChange(settings)
  }, [settings, onSettingsChange])

  // Transparent output requires PNG; force it while background removal is enabled.
  useEffect(() => {
    if (removeBackground && settings.imageFormat !== 'png') {
      setSettings(prev => ({ ...prev, imageFormat: 'png' }))
    }
  }, [removeBackground, settings.imageFormat])

  const handleChange = <K extends keyof SpriteOutputSettings>(
    key: K,
    value: SpriteOutputSettings[K]
  ) => {
    setSettings(prev => ({ ...prev, [key]: value }))
  }

  // Calculate actual grid dimensions
  const actualRows = settings.spriteRows > 0
    ? settings.spriteRows
    : Math.ceil(estimatedFrames / settings.spriteColumns)

  const actualColumns = settings.spriteColumns
  const totalCells = actualColumns * actualRows
  const emptySlots = totalCells - estimatedFrames

  return (
    <div className="space-y-4 p-4 border rounded-lg">
      <h3 className="font-medium">출력 설정</h3>

      {/* Output Format */}
      <div className="space-y-2">
        <Label>출력 형식</Label>
        <Select
          value={settings.format}
          onValueChange={(value: 'sprite' | 'zip') => handleChange('format', value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="sprite">스프라이트 시트 (이미지 한 장)</SelectItem>
            <SelectItem value="zip">ZIP 압축파일 (개별 프레임)</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Sprite Grid Settings (only for sprite format) */}
      {settings.format === 'sprite' && (
        <div className="space-y-4 p-3 bg-muted rounded-lg">
          <div className="space-y-2">
            <div className="flex justify-between">
              <Label>열 (Columns)</Label>
              <span className="text-sm font-medium">{settings.spriteColumns}</span>
            </div>
            <Slider
              value={[settings.spriteColumns]}
              min={1}
              max={20}
              step={1}
              onValueChange={([value]) => handleChange('spriteColumns', value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between">
              <Label>행 (Rows)</Label>
              <span className="text-sm font-medium">
                {settings.spriteRows === 0 ? `자동 (${actualRows})` : settings.spriteRows}
              </span>
            </div>
            <Slider
              value={[settings.spriteRows]}
              min={0}
              max={50}
              step={1}
              onValueChange={([value]) => handleChange('spriteRows', value)}
            />
            <p className="text-xs text-muted-foreground">
              0 = 프레임 수에 맞춰 자동 계산
            </p>
          </div>

          <div className="text-sm space-y-1">
            <div className="flex justify-between text-muted-foreground">
              <span>격자 크기:</span>
              <span className="font-medium text-foreground">{actualColumns} × {actualRows}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>전체 칸 수:</span>
              <span className="font-medium text-foreground">{totalCells}</span>
            </div>
            <div className="flex justify-between text-muted-foreground">
              <span>프레임 수:</span>
              <span className="font-medium text-foreground">{estimatedFrames}</span>
            </div>
            {emptySlots > 0 && settings.spriteRows > 0 && (
              <div className="flex justify-between text-yellow-600">
                <span>빈 칸:</span>
                <span className="font-medium">{emptySlots}</span>
              </div>
            )}
            {settings.spriteRows > 0 && estimatedFrames > totalCells && (
              <div className="flex justify-between text-destructive">
                <span>초과 프레임:</span>
                <span className="font-medium">{estimatedFrames - totalCells}개 (잘려나가요)</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Image Format */}
      <div className="space-y-2">
        <Label>이미지 형식</Label>
        <Select
          value={settings.imageFormat}
          onValueChange={(value: 'png' | 'jpg') => handleChange('imageFormat', value)}
          disabled={removeBackground}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="png">PNG (무손실, 큰 용량)</SelectItem>
            <SelectItem value="jpg" disabled={removeBackground}>JPG (손실 압축, 작은 용량)</SelectItem>
          </SelectContent>
        </Select>
        {removeBackground && (
          <p className="text-xs text-muted-foreground">
            투명 배경은 알파 채널이 필요해서 PNG로 고정돼요.
          </p>
        )}
      </div>

      {/* Quality (only for JPG) */}
      {settings.imageFormat === 'jpg' && !removeBackground && (
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label>화질</Label>
            <span className="text-sm font-medium">{settings.quality}%</span>
          </div>
          <Slider
            value={[settings.quality]}
            min={10}
            max={100}
            step={5}
            onValueChange={([value]) => handleChange('quality', value)}
          />
          <p className="text-xs text-muted-foreground">
            화질이 높을수록 파일 용량도 커져요
          </p>
        </div>
      )}

      {/* Output Preview */}
      <div className="p-3 bg-primary/10 rounded-lg space-y-1">
        <p className="text-sm font-medium">출력 미리보기</p>
        {settings.format === 'sprite' ? (
          <p className="text-sm text-muted-foreground">
            {actualColumns}×{actualRows} 격자의 {settings.imageFormat.toUpperCase()} 스프라이트 시트 1장
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {settings.imageFormat.toUpperCase()} 이미지 {estimatedFrames}장이 담긴 ZIP 파일
          </p>
        )}
      </div>
    </div>
  )
}
