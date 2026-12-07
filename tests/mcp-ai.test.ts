import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// Separate opt-in test: real ONNX inference, no mocking or cloud image upload.
test('AI background removal works through MCP from a different working directory', { timeout: 180_000 }, async () => {
  await mkdir('tmp', { recursive: true })
  const root = path.resolve('.')
  const output = await mkdtemp(path.join(root, 'tmp', 'mcp-ai-'))
  const client = new Client({ name: 'ai-test', version: '1' })
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [path.join(root, 'node_modules/tsx/dist/cli.mjs'), path.join(root, 'mcp/index.ts')], cwd: output,
    env: { TOSPRITE_INPUT_ROOT: root, TOSPRITE_OUTPUT_DIR: output }, stderr: 'pipe' })
  let stderr = ''
  transport.stderr?.on('data', chunk => { stderr += chunk.toString() })
  const call = async (name: string, args: Record<string, unknown>) => {
    const response = await client.callTool({ name, arguments: args })
    assert.notEqual(response.isError, true, JSON.stringify(response) + stderr)
    return (response.structuredContent as { result: any }).result
  }
  try {
    await client.connect(transport)
    const asset = await call('inspect_asset', { path: 'samples/original.png' })
    const submission = await call('remove_background', { assetIds: [asset.id], mode: 'ai', strength: 10 })
    for (let i = 0; i < 150; i++) {
      const job = await call('get_job', { jobId: submission.jobId })
      if (job.status === 'failed') assert.fail(job.error + '\n' + stderr)
      if (job.status === 'succeeded') {
        const frame = job.result.frames[0]
        const metadata = await sharp(frame.path).metadata()
        assert.equal(metadata.width, asset.width)
        assert.equal(metadata.height, asset.height)
        assert.equal(frame.hasTransparency, true)
        assert.notDeepEqual(await readFile(frame.path), await readFile(asset.path))
        const { data } = await sharp(frame.path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        let foreground = 0, background = 0
        for (let p = 3; p < data.length; p += 4) { if (data[p] > 128) foreground++; if (data[p] < 128) background++ }
        assert.ok(foreground > 0 && background > 0, 'Result must contain both a foreground and transparent background')
        console.error(`AI preview artifact: ${frame.path}`)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    assert.fail('AI job timed out\n' + stderr)
  } catch (error) {
    console.error('MCP inference stderr:', stderr)
    throw error
  } finally { await client.close() }
})
