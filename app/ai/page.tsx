import Link from 'next/link'

export const metadata = { title: 'AI 연결 및 Skill 다운로드 | toSprite' }

export default function AiPage() {
  return (
    <div className="container mx-auto max-w-3xl px-6 py-16 space-y-8">
      <Link href="/" className="text-sm underline">← toSprite</Link>
      <div className="space-y-3">
        <h1 className="text-3xl font-bold">AI와 함께 스프라이트 만들기</h1>
        <p className="text-muted-foreground">이미지나 영상을 올리고 AI에게 배경 제거, 오브젝트 분리, 스프라이트 시트 생성을 요청하세요.</p>
      </div>
      <section className="rounded-lg border p-6 space-y-4">
        <h2 className="text-xl font-semibold">1. MCP 연결</h2>
        <p>Streamable HTTP와 Bearer 인증을 지원하는 AI 클라이언트에 아래 주소를 등록하세요. API 키는 서버 운영자에게 받으세요.</p>
        <code className="block break-all rounded bg-muted p-3">https://sprite.cloudish.cloud/mcp</code>
        <p className="text-sm text-muted-foreground">인증 헤더: Authorization: Bearer YOUR_API_KEY. OAuth 전용 클라이언트는 현재 지원하지 않습니다.</p>
      </section>
      <section className="rounded-lg border p-6 space-y-4">
        <h2 className="text-xl font-semibold">2. Skill 다운로드</h2>
        <p>ZIP을 풀고 tosprite 폴더를 AI 클라이언트의 Skill 폴더에 설치하세요. Skill은 작업 요령을 제공하며, MCP 연결은 별도로 필요합니다.</p>
        <div className="flex flex-wrap gap-4">
          <a href="/downloads/tosprite-skill.zip" download className="rounded-md bg-primary px-4 py-2 text-primary-foreground">Skill ZIP 다운로드</a>
          <a href="/downloads/tosprite/SKILL.md" className="px-4 py-2 underline">SKILL.md 보기</a>
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">3. 작업 요청</h2>
        <p className="rounded-lg bg-muted p-4">“이 이미지의 배경을 지우고 오브젝트를 분리해 줘. 미리보기를 확인한 다음 6열 PNG 시트와 다운로드 링크를 만들어 줘.”</p>
        <p className="text-sm text-muted-foreground">결과 링크는 15분 동안 유효합니다. 연결 세션이 종료되거나 서버가 재시작되면 작업 파일이 삭제됩니다. 필요한 결과는 내려받아 보관하세요.</p>
      </section>
    </div>
  )
}
