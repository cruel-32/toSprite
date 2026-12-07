import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import sharp from 'sharp'

const endpoint = process.env.MCP_TEST_URL || 'http://127.0.0.1:3004/mcp'
const apiKey = process.env.MCP_API_KEY
if (!apiKey) throw new Error('MCP_API_KEY is required for the remote smoke test')
const client = new Client({ name: 'container-smoke', version: '1' })
const transport = new StreamableHTTPClientTransport(new URL(endpoint), { requestInit: { headers: { Authorization: `Bearer ${apiKey}` } } })
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args })
  assert.notEqual(result.isError, true, JSON.stringify(result))
  return result.structuredContent.result
}
try {
  await client.connect(transport)
  const image = await sharp({ create: { width: 16, height: 16, channels: 4, background: '#008000' } }).png().toBuffer()
  const uploaded = await call('upload_asset', { filename: 'source.png', base64: image.toString('base64') })
  const wait = async jobId => {
    for (let i = 0; i < 120; i++) {
      const job = await call('get_job', { jobId })
      if (job.status === 'failed') assert.fail(job.error)
      if (job.status === 'succeeded') return job.result
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    assert.fail('Remote job timed out')
  }
  const removed = await wait((await call('remove_background', { assetIds: [uploaded.id], mode: 'chromakey', chromaKey: { color: '#008000', similarity: 0.2, blend: 0.1 } })).jobId)
  assert.equal(removed.frames[0].hasTransparency, true)
  const exported = await wait((await call('export_sprite', { frames: [{ assetId: removed.frames[0].id }], columns: 1 })).jobId)
  const response = await fetch(exported.asset.downloadUrl)
  assert.equal(response.status, 200)
  assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width, 16)
  console.log('Remote/container MCP smoke passed: initialize, upload, FFmpeg, export and signed download.')
} finally {
  await transport.terminateSession().catch(() => {})
  await client.close()
}
