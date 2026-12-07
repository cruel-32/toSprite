import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto'
import { mkdir, rm, readdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { SpriteService } from './service'
import { createServer } from './server'

export interface HttpConfig {
  apiKey: string
  publicUrl: string
  dataDir: string
  allowedOrigins?: string[]
  sessionTtlMs?: number
  maxSessions?: number
}
class HttpError extends Error { constructor(readonly status: number, message: string) { super(message) } }
const equal = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}
async function bytes(req: IncomingMessage, max: number) {
  if (Number(req.headers['content-length']) > max) throw new HttpError(413, 'Request body too large')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) throw new HttpError(413, 'Request body too large')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

export async function createRemoteApp(config: HttpConfig) {
  if (config.apiKey.length < 32) throw new Error('MCP_API_KEY must contain at least 32 characters.')
  const publicUrl = new URL(config.publicUrl)
  if (!['https:', 'http:'].includes(publicUrl.protocol) || publicUrl.pathname !== '/' || publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash) throw new Error('MCP_PUBLIC_URL must be an origin, e.g. https://sprite.cloudish.cloud')
  const ttl = config.sessionTtlMs ?? 24 * 60 * 60 * 1000
  const maxSessions = config.maxSessions ?? 8
  if (!Number.isFinite(ttl) || ttl < 1000 || !Number.isInteger(maxSessions) || maxSessions < 1) throw new Error('Invalid session limits')
  const sessionsRoot = path.resolve(config.dataDir, 'sessions')
  await mkdir(sessionsRoot, { recursive: true })
  // This directory is exclusively owned by this single-instance server.
  // Session handles cannot survive a restart, so remove orphaned session files.
  for (const entry of await readdir(sessionsRoot, { withFileTypes: true })) {
    if (/^[0-9a-f-]{36}$/.test(entry.name) && entry.isDirectory()) await rm(path.join(sessionsRoot, entry.name), { recursive: true, force: true })
  }
  type Session = { service: SpriteService; transport: StreamableHTTPServerTransport; server: ReturnType<typeof createServer>; touched: number; root: string; uploads: number; uploadBytes: number }
  const sessions = new Map<string, Session>()
  const scheduler = { tail: Promise.resolve() }
  const pendingCleanup = new Set<Promise<unknown>>()
  const signature = (sessionId: string, assetId: string, kind: string, expires: string) => createHmac('sha256', config.apiKey).update(`${sessionId}/${assetId}/${kind}/${expires}`).digest('hex')
  const downloadUrl = (sessionId: string, assetId: string, kind = 'file') => {
    const expires = String(Math.floor(Date.now() / 1000) + 900)
    return `${config.publicUrl.replace(/\/$/, '')}/mcp/assets/${sessionId}/${assetId}/${kind}?expires=${expires}&signature=${signature(sessionId, assetId, kind, expires)}`
  }
  function present(sessionId: string, value: unknown): unknown {
    if (typeof value === 'string') return value.replaceAll(sessionsRoot, '[sessions]')
    if (Array.isArray(value)) return value.map(item => present(sessionId, item))
    if (!value || typeof value !== 'object') return value
    const object = value as Record<string, unknown>
    const mapped: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(object)) {
      if (key === 'path' || key === 'manifestPath') continue
      mapped[key] = present(sessionId, item)
    }
    if (typeof object.path === 'string' && typeof object.id === 'string') mapped.downloadUrl = downloadUrl(sessionId, object.id)
    if (typeof object.manifestPath === 'string' && object.asset && typeof object.asset === 'object') mapped.manifestUrl = downloadUrl(sessionId, (object.asset as { id: string }).id, 'manifest')
    return mapped
  }
  function retire(sessionId: string) {
    const session = sessions.get(sessionId)
    if (!session) return
    sessions.delete(sessionId)
    const cleanup = session.service.idle().then(() => rm(session.root, { recursive: true, force: true })).catch(error => console.error('Session cleanup failed:', error))
    pendingCleanup.add(cleanup)
    void cleanup.finally(() => pendingCleanup.delete(cleanup))
  }
  const timer = setInterval(() => {
    for (const [id, session] of sessions) {
      if (!session.service.busy && Date.now() - session.touched > ttl) {
        void session.server.close().finally(() => retire(id))
      }
    }
  }, Math.min(ttl, 60_000))
  timer.unref()

  const http = createHttpServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    try {
      const url = new URL(req.url || '/', config.publicUrl)
      if (url.pathname === '/health' && req.method === 'GET') return json(res, 200, { ok: true })
      if (req.headers.host !== new URL(config.publicUrl).host) throw new HttpError(403, 'Unexpected Host header')
      const origin = req.headers.origin
      const origins = [new URL(config.publicUrl).origin, ...(config.allowedOrigins ?? [])]
      if (origin && !origins.includes(origin)) throw new HttpError(403, 'Origin not allowed')
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Vary', 'Origin')
        res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id')
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version, X-Filename, Accept' })
        return res.end()
      }
      const artifact = /^\/mcp\/assets\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/(file|manifest)$/.exec(url.pathname)
      if (artifact && req.method === 'GET') {
        const [, sessionId, assetId, kind] = artifact
        const expires = url.searchParams.get('expires') || ''
        const sig = url.searchParams.get('signature') || ''
        if (!/^\d+$/.test(expires) || Number(expires) <= Date.now() / 1000 || !equal(sig, signature(sessionId, assetId, kind, expires))) throw new HttpError(403, 'Invalid or expired download link')
        const session = sessions.get(sessionId)
        if (!session) throw new HttpError(404, 'Session expired; upload again')
        const asset = session.service.asset(assetId)
        const file = kind === 'manifest' ? `${asset.path}.json` : asset.path
        session.touched = Date.now()
        const mime: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.zip': 'application/zip' }
        res.setHeader('Content-Type', kind === 'manifest' ? 'application/json' : mime[path.extname(asset.path)] || 'application/octet-stream')
        res.setHeader('Cache-Control', 'private, no-store')
        res.setHeader('Content-Disposition', `attachment; filename="${assetId}${kind === 'manifest' ? '.json' : path.extname(asset.path)}"`)
        await pipeline(createReadStream(file), res)
        return
      }
      if (!equal(req.headers.authorization || '', `Bearer ${config.apiKey}`)) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="tosprite"')
        throw new HttpError(401, 'Bearer API key required')
      }
      const sessionId = typeof req.headers['mcp-session-id'] === 'string' ? req.headers['mcp-session-id'] : undefined
      let session = sessionId ? sessions.get(sessionId) : undefined
      if (sessionId && !session) throw new HttpError(404, 'Unknown or expired MCP session')
      if (url.pathname === '/mcp/uploads' && req.method === 'POST') {
        if (!session || !sessionId) throw new HttpError(400, 'Initialize MCP first and send Mcp-Session-Id')
        if (session.uploads >= 256 || session.uploadBytes >= 512 * 1024 * 1024) throw new HttpError(429, 'Session upload quota reached')
        const filename = req.headers['x-filename']
        if (typeof filename !== 'string') throw new HttpError(400, 'X-Filename header required (URL-encoded UTF-8)')
        const buffer = await bytes(req, Math.min(100 * 1024 * 1024, 512 * 1024 * 1024 - session.uploadBytes))
        session.uploads++
        session.uploadBytes += buffer.length
        session.touched = Date.now()
        return json(res, 201, { result: present(sessionId, await session.service.upload(decodeURIComponent(filename), buffer)) })
      }
      if (url.pathname !== '/mcp') throw new HttpError(404, 'Not found')
      if (!['POST', 'GET', 'DELETE'].includes(req.method || '')) throw new HttpError(405, 'Method not allowed')
      let body: unknown
      if (req.method === 'POST') {
        if (!req.headers['content-type']?.includes('application/json')) throw new HttpError(415, 'Expected application/json')
        try { body = JSON.parse((await bytes(req, 12 * 1024 * 1024)).toString('utf8')) }
        catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Invalid JSON') }
      }
      if (!session) {
        if (req.method !== 'POST' || !isInitializeRequest(body)) throw new HttpError(400, 'Initialize MCP before calling tools')
        if (sessions.size >= maxSessions) throw new HttpError(503, 'Session capacity reached')
        const id = randomUUID()
        const root = path.join(sessionsRoot, id)
        const service = new SpriteService(root, path.join(root, 'output'), scheduler)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => id, enableJsonResponse: true })
        const server = createServer(service, { uploadUrl: `${config.publicUrl.replace(/\/$/, '')}/mcp/uploads`, present: value => present(id, value) })
        session = { service, transport, server, root, touched: Date.now(), uploads: 0, uploadBytes: 0 }
        sessions.set(id, session)
        await server.connect(transport)
        const onclose = transport.onclose
        transport.onclose = () => { onclose?.(); retire(id) }
      }
      session.touched = Date.now()
      await session.transport.handleRequest(req, res, body)
      if (!session.transport.sessionId) {
        await session.server.close()
        for (const [id, entry] of sessions) if (entry === session) retire(id)
      }
    } catch (error) {
      if (res.headersSent || res.destroyed) return
      const status = error instanceof HttpError ? error.status : 400
      const message = error instanceof HttpError ? error.message : 'Request failed; verify the file and session.'
      json(res, status, { error: message })
    }
  })
  http.requestTimeout = 120_000
  return {
    http,
    async close() {
      clearInterval(timer)
      const closed = new Promise<void>(resolve => http.close(() => resolve()))
      http.closeAllConnections()
      await Promise.all([...sessions.values()].map(session => session.server.close()))
      for (const id of sessions.keys()) retire(id)
      await Promise.all(pendingCleanup)
      await closed
    },
  }
}
