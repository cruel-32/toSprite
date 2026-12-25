import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { OperatorAuthProvider } from '@/components/operator-auth-provider'
import { OperatorAuthNav } from '@/components/operator-auth-nav'
import './globals.css'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
  title: '동영상·GIF → 스프라이트 변환기',
  description: '동영상과 GIF 파일을 스프라이트 시트나 개별 프레임으로 변환해요',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="ko">
      <body className={inter.className}>
        <OperatorAuthProvider>
          <main className="min-h-screen bg-background">
            <nav className="border-b px-6 py-3 flex items-center justify-end gap-4 text-sm" aria-label="상단 메뉴">
              <a href="/ai" className="underline">AI 연결 · Skill 다운로드</a>
              <OperatorAuthNav />
            </nav>
            {children}
          </main>
        </OperatorAuthProvider>
      </body>
    </html>
  )
}
