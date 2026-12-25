"use client"

import React, { useCallback, useEffect, useState } from 'react'
import { Upload, FileVideo, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { formatFileSize, MAX_FILE_SIZE } from '@/lib/utils'
import { isTimelineFile } from '@/lib/media-formats'
import { useOperatorAuth } from '@/components/operator-auth-provider'

interface VideoUploadProps {
  onUploadComplete: (videoId: string) => void
}

export function VideoUpload({ onUploadComplete }: VideoUploadProps) {
  const { isOperator, maxFileSize } = useOperatorAuth()
  const effectiveMaxFileSize = isOperator ? null : (maxFileSize ?? MAX_FILE_SIZE)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (effectiveMaxFileSize === null) {
      setError(null)
    }
  }, [effectiveMaxFileSize])

  const validateFile = useCallback((file: File): string | null => {
    if (!isTimelineFile(file.name, file.type)) {
      return '동영상 또는 GIF 파일을 업로드해주세요 (MP4, WebM, OGG, MOV, AVI, MKV, GIF)'
    }
    if (effectiveMaxFileSize !== null && file.size > effectiveMaxFileSize) {
      return `파일 크기는 ${formatFileSize(effectiveMaxFileSize)} 이하여야 해요`
    }
    return null
  }, [effectiveMaxFileSize])

  const handleFile = useCallback((file: File) => {
    const validationError = validateFile(file)
    if (validationError) {
      setError(validationError)
      return
    }
    setError(null)
    setSelectedFile(file)
  }, [validateFile])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }, [handleFile])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
  }, [handleFile])

  const handleUpload = async () => {
    if (!selectedFile) return

    setUploading(true)
    setProgress(0)
    setError(null)

    const formData = new FormData()
    formData.append('video', selectedFile)

    try {
      const xhr = new XMLHttpRequest()

      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          setProgress(Math.round((e.loaded / e.total) * 100))
        }
      })

      const response = await new Promise<{ success: boolean; videoId?: string; error?: string }>((resolve, reject) => {
        xhr.addEventListener('load', () => {
          if (xhr.status === 200) {
            resolve(JSON.parse(xhr.responseText))
          } else {
            try { reject(new Error(JSON.parse(xhr.responseText).error || '업로드에 실패했어요')) }
            catch { reject(new Error('업로드에 실패했어요')) }
          }
        })
        xhr.addEventListener('error', () => reject(new Error('업로드에 실패했어요')))
        xhr.open('POST', '/api/upload')
        xhr.send(formData)
      })

      if (response.success && response.videoId) {
        onUploadComplete(response.videoId)
      } else {
        setError(response.error || '업로드에 실패했어요')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '업로드에 실패했어요')
    } finally {
      setUploading(false)
    }
  }

  const handleRemoveFile = () => {
    setSelectedFile(null)
    setError(null)
  }

  return (
    <Card className="w-full max-w-2xl mx-auto">
      <CardContent className="p-6">
        {!selectedFile ? (
          <div
            className={`
              border-2 border-dashed rounded-lg p-12 text-center cursor-pointer
              transition-colors duration-200
              ${isDragging
                ? 'border-primary bg-primary/5'
                : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-muted/50'
              }
            `}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => document.getElementById('file-input')?.click()}
          >
            <input
              id="file-input"
              type="file"
              accept="video/*,image/gif,.gif"
              className="hidden"
              onChange={handleFileSelect}
            />
            <Upload className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
            <p className="text-lg font-medium mb-2">
              동영상 또는 GIF를 여기로 드래그해서 놓아주세요
            </p>
            <p className="text-sm text-muted-foreground mb-4">
              또는 클릭해서 파일 선택
            </p>
            <p className="text-xs text-muted-foreground">
              MP4, WebM, OGG, MOV, AVI, MKV, GIF 지원 ({effectiveMaxFileSize === null ? '용량 제한 없음 · 운영자' : `최대 ${formatFileSize(effectiveMaxFileSize)}`})
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-4 p-4 bg-muted rounded-lg">
              <FileVideo className="w-10 h-10 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{selectedFile.name}</p>
                <p className="text-sm text-muted-foreground">
                  {formatFileSize(selectedFile.size)}
                </p>
              </div>
              {!uploading && (
                <Button variant="ghost" size="icon" onClick={handleRemoveFile}>
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>

            {uploading && (
              <div className="space-y-2">
                <Progress value={progress} />
                <p className="text-sm text-center text-muted-foreground">
                  {progress === 100 ? '파일 분석 및 미리보기 준비 중...' : `업로드 중... ${progress}%`}
                </p>
              </div>
            )}

            {!uploading && (
              <Button className="w-full" onClick={handleUpload}>
                <Upload className="w-4 h-4 mr-2" />
                업로드
              </Button>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 p-3 bg-destructive/10 border border-destructive/20 rounded-md">
            <p className="text-sm text-destructive">{error}</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
