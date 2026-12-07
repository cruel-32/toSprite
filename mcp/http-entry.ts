import { createRemoteApp } from './http'

async function main() {
  const app = await createRemoteApp({
    apiKey: process.env.MCP_API_KEY || '',
    publicUrl: process.env.MCP_PUBLIC_URL || 'https://sprite.cloudish.cloud',
    dataDir: process.env.MCP_DATA_DIR || '.tosprite-mcp',
    allowedOrigins: (process.env.MCP_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean),
    sessionTtlMs: Number(process.env.MCP_SESSION_TTL_HOURS || 24) * 3600_000,
    maxSessions: Number(process.env.MCP_MAX_SESSIONS || 8),
  })
  app.http.listen(Number(process.env.MCP_PORT || 3004), '0.0.0.0', () => console.error('toSprite remote MCP listening'))
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    void app.close().then(() => process.exit(0))
  })
}
main().catch(error => { console.error(error); process.exitCode = 1 })
