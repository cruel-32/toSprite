const CLEANUP_INTERVAL_MS = 60 * 60 * 1000 // 1시간마다 실행

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { cleanupExpiredUploads } = await import('./lib/cleanup')

    const runCleanup = () => {
      cleanupExpiredUploads().catch((err) => console.error('업로드 정리 작업 실패:', err))
    }

    runCleanup()
    setInterval(runCleanup, CLEANUP_INTERVAL_MS)
  }
}
