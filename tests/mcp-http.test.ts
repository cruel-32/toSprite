import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { unzipSync } from 'fflate'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createRemoteApp } from '../mcp/http'
import { request as httpRequest } from 'node:http'

async function fixture(ttl = 60_000) {
  await mkdir('tmp', { recursive: true })
  const dataDir = await mkdtemp(path.resolve('tmp', 'mcp-http-'))
  const config = { apiKey: 'test-key-that-is-at-least-32-characters', publicUrl: 'http://127.0.0.1', dataDir, sessionTtlMs: ttl }
  const app = await createRemoteApp(config)
  await new Promise<void>(resolve => app.http.listen(0, '127.0.0.1', resolve))
  config.publicUrl = `http://127.0.0.1:${(app.http.address() as { port: number }).port}`
  const connect = async () => {
    const client = new Client({ name: 'remote-test', version: '1' })
    const transport = new StreamableHTTPClientTransport(new URL(config.publicUrl + '/mcp'), { requestInit: { headers: { Authorization: `Bearer ${config.apiKey}` } } })
    await client.connect(transport)
    return { client, transport }
  }
  return { app, config, connect }
}
const call = async (client: Client, name: string, args: Record<string, unknown>) => {
  const response = await client.callTool({ name, arguments: args })
  assert.notEqual(response.isError, true, JSON.stringify(response))
  return (response.structuredContent as { result: any }).result
}
const wait = async (client: Client, jobId: string) => {
  for (let i = 0; i < 100; i++) {
    const job = await call(client, 'get_job', { jobId })
    if (job.status === 'failed') assert.fail(job.error)
    if (job.status === 'succeeded') return job.result
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.fail('Job did not complete')
}

test('remote HTTP: upload, isolate sessions, process, preview and download signed artifacts', async () => {
  const { app, config, connect } = await fixture()
  const one = await connect(), two = await connect()
  try {
    assert.equal((await one.client.listTools()).tools.length, 8)
    const image = await sharp({ create: { width: 8, height: 8, channels: 4, background: '#ff0000' } }).png().toBuffer()
    const asset = await call(one.client, 'upload_asset', { filename: 'test.png', base64: image.toString('base64') })
    assert.equal(asset.width, 8)
    assert.equal(asset.path, undefined)
    const other = await two.client.callTool({ name: 'inspect_asset', arguments: { assetId: asset.id } })
    assert.equal(other.isError, true)
    const localPath = await one.client.callTool({ name: 'inspect_asset', arguments: { path: '/etc/passwd' } })
    assert.equal(localPath.isError, true)
    const wrongEncoding = await one.client.callTool({ name: 'upload_asset', arguments: { filename: 'x.png', base64: '!!!!' } })
    assert.equal(wrongEncoding.isError, true)
    const upload = await fetch(config.publicUrl + '/mcp/uploads', { method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Mcp-Session-Id': one.transport.sessionId!, 'X-Filename': 'second.png', 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(image) })
    assert.equal(upload.status, 201)
    const imported = (await upload.json()).result
    assert.equal(imported.path, undefined)
    for (const format of ['sprite', 'zip']) {
      const job = await call(one.client, 'export_sprite', { frames: [{ assetId: asset.id }, { assetId: imported.id }], columns: 2, format })
      const exported = await wait(one.client, job.jobId)
      assert.ok(!JSON.stringify(exported).includes(config.dataDir), 'Container paths must not leak')
      const download = await fetch(exported.asset.downloadUrl)
      assert.equal(download.status, 200)
      const data = Buffer.from(await download.arrayBuffer())
      if (format === 'sprite') assert.equal((await sharp(data).metadata()).width, 16)
      else assert.equal(Object.keys(unzipSync(data)).length, 3)
      const manifest = await fetch(exported.manifestUrl)
      assert.equal((await manifest.json()).frameCount, 2)
      const invalid = new URL(exported.asset.downloadUrl)
      invalid.searchParams.set('expires', '1')
      assert.equal((await fetch(invalid)).status, 403)
      invalid.searchParams.set('expires', String(Math.floor(Date.now() / 1000) + 100))
      assert.equal((await fetch(invalid)).status, 403)
    }
    const preview = await one.client.callTool({ name: 'preview_asset', arguments: { assetId: asset.id } })
    assert.equal((preview.content as { type: string }[])[0].type, 'image')
    await one.transport.terminateSession()
    assert.equal((await fetch(asset.downloadUrl)).status, 404)
  } finally { await one.client.close(); await two.client.close(); await app.close() }
})

test('remote HTTP rejects missing auth, hostile origins/hosts and oversized bodies', async () => {
  const { app, config } = await fixture()
  try {
    assert.equal((await fetch(config.publicUrl + '/health')).status, 200)
    assert.equal((await fetch(config.publicUrl + '/mcp', { method: 'POST' })).status, 401)
    assert.equal((await fetch(config.publicUrl + '/mcp', { headers: { Authorization: `Bearer ${config.apiKey}`, Origin: 'https://evil.test' } })).status, 403)
    const badHostStatus = await new Promise<number | undefined>((resolve, reject) => {
      const req = httpRequest(config.publicUrl + '/mcp', { headers: { Host: 'evil.test', Authorization: `Bearer ${config.apiKey}` } }, res => { res.resume(); resolve(res.statusCode) })
      req.on('error', reject)
      req.end()
    })
    assert.equal(badHostStatus, 403)
    const preflight = await fetch(config.publicUrl + '/mcp', { method: 'OPTIONS', headers: { Origin: config.publicUrl } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), config.publicUrl)
    assert.equal((await fetch(config.publicUrl + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }, body: '{' })).status, 400)
    assert.equal((await fetch(config.publicUrl + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }, body: ' '.repeat(12 * 1024 * 1024 + 1) })).status, 413)
  } finally { await app.close() }
})

test('expired sessions stop exposing downloads', async () => {
  const { app, config, connect } = await fixture(1000)
  const { client, transport } = await connect()
  try {
    const image = await sharp({ create: { width: 1, height: 1, channels: 4, background: 'red' } }).png().toBuffer()
    const asset = await call(client, 'upload_asset', { filename: 'test.png', base64: image.toString('base64') })
    await new Promise(resolve => setTimeout(resolve, 2200))
    assert.equal((await fetch(asset.downloadUrl)).status, 404)
    assert.equal((await fetch(config.publicUrl + '/mcp', { headers: { Authorization: `Bearer ${config.apiKey}`, 'Mcp-Session-Id': transport.sessionId! } })).status, 404)
  } finally { await client.close(); await app.close() }
})
