"use client"

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { VideoUpload } from '@/components/video-upload'
import { PngObjectSplitter } from '@/components/png-object-splitter'
import { useOperatorAuth } from '@/components/operator-auth-provider'
import { FileVideo, Scissors } from 'lucide-react'

type HomeTab = 'video' | 'png'

export default function HomePage() {
  const router = useRouter()
  const { isOperator } = useOperatorAuth()
  const [tab, setTab] = useState<HomeTab>('video')

  const handleUploadComplete = (videoId: string) => {
    router.push(`/editor?videoId=${videoId}`)
  }

  return (
    <div className="container mx-auto py-12 px-4">
      <div className="max-w-md mx-auto mb-10 flex items-center gap-1 p-1 bg-muted rounded-lg">
        <button
          className={`flex-1 flex items-center justify-center gap-2 text-sm py-2 rounded-md transition-colors ${tab === 'video' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
          onClick={() => setTab('video')}
        >
          <FileVideo className="w-4 h-4" />
          동영상·GIF → 스프라이트
        </button>
        <button
          className={`flex-1 flex items-center justify-center gap-2 text-sm py-2 rounded-md transition-colors ${tab === 'png' ? 'bg-background shadow font-medium' : 'text-muted-foreground'}`}
          onClick={() => setTab('png')}
        >
          <Scissors className="w-4 h-4" />
          PNG 오브젝트 분리
        </button>
      </div>

      {tab === 'video' ? (
        <>
          <div className="text-center mb-12">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4">
              <FileVideo className="w-8 h-8 text-primary" />
            </div>
            <h1 className="text-4xl font-bold tracking-tight mb-4">
              동영상·GIF → 스프라이트 변환기
            </h1>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              동영상이나 GIF를 업로드하면 스프라이트 시트나 개별 프레임으로 변환해드려요.
              게임 개발, 애니메이션, 웹 그래픽 작업에 딱이에요.
            </p>
          </div>

          <VideoUpload onUploadComplete={handleUploadComplete} />

          <div className="mt-12 max-w-2xl mx-auto">
            <h2 className="text-xl font-semibold mb-4 text-center">이용 방법</h2>
            <div className="grid gap-6 md:grid-cols-3">
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  1
                </div>
                <h3 className="font-medium mb-1">동영상·GIF 업로드</h3>
                <p className="text-sm text-muted-foreground">
                  {isOperator
                    ? '동영상 또는 GIF 파일을 업로드하세요 (용량 제한 없음)'
                    : '동영상 또는 GIF 파일을 업로드하세요 (최대 100MB)'}
                </p>
              </div>
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  2
                </div>
                <h3 className="font-medium mb-1">설정</h3>
                <p className="text-sm text-muted-foreground">
                  프레임 속도, 크롭 영역, 출력 옵션을 설정하세요
                </p>
              </div>
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  3
                </div>
                <h3 className="font-medium mb-1">다운로드</h3>
                <p className="text-sm text-muted-foreground">
                  스프라이트 시트나 프레임 ZIP 파일을 받으세요
                </p>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="text-center mb-12">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4">
              <Scissors className="w-8 h-8 text-primary" />
            </div>
            <h1 className="text-4xl font-bold tracking-tight mb-4">
              PNG 오브젝트 분리 도구
            </h1>
            <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
              PNG, JPG, WebP 등 이미지를 업로드하면 배경을 지우고, 여백을 잘라내고, 이미지 안에 떨어져 있는
              오브젝트들을 자동으로 찾아 원하는 것만 개별 PNG로 받을 수 있어요.
            </p>
          </div>

          <PngObjectSplitter />

          <div className="mt-12 max-w-2xl mx-auto">
            <h2 className="text-xl font-semibold mb-4 text-center">이용 방법</h2>
            <div className="grid gap-6 md:grid-cols-3">
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  1
                </div>
                <h3 className="font-medium mb-1">이미지 업로드</h3>
                <p className="text-sm text-muted-foreground">
                  PNG, JPG 등 무엇이든 올리세요. 배경이 불투명하면 AI/크로마키로 지워드려요
                </p>
              </div>
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  2
                </div>
                <h3 className="font-medium mb-1">트림 & 분리</h3>
                <p className="text-sm text-muted-foreground">
                  여백을 잘라내고 떨어진 오브젝트를 자동으로 감지해요
                </p>
              </div>
              <div className="text-center p-4">
                <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center mx-auto mb-3 text-lg font-bold">
                  3
                </div>
                <h3 className="font-medium mb-1">선택 & 다운로드</h3>
                <p className="text-sm text-muted-foreground">
                  원하는 오브젝트만 골라 개별 또는 ZIP으로 받으세요
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
