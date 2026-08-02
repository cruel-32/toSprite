"use client"

import { useRouter } from 'next/navigation'
import { VideoUpload } from '@/components/video-upload'
import { FileVideo } from 'lucide-react'

export default function HomePage() {
  const router = useRouter()

  const handleUploadComplete = (videoId: string, videoUrl: string) => {
    // Navigate to editor with video ID
    router.push(`/editor?id=${videoId}`)
  }

  return (
    <div className="container mx-auto py-12 px-4">
      <div className="text-center mb-12">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4">
          <FileVideo className="w-8 h-8 text-primary" />
        </div>
        <h1 className="text-4xl font-bold tracking-tight mb-4">
          비디오 → 스프라이트 변환기
        </h1>
        <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
          비디오를 업로드하면 스프라이트 시트나 개별 프레임으로 변환해드려요.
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
            <h3 className="font-medium mb-1">비디오 업로드</h3>
            <p className="text-sm text-muted-foreground">
              비디오 파일을 업로드하세요 (최대 100MB)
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
    </div>
  )
}
