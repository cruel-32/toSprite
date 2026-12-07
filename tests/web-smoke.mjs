import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { unzipSync } from 'fflate'

await mkdir('tmp', { recursive: true })
const root = await mkdtemp(path.resolve('tmp', 'web-smoke-'))
const video = path.join(root, 'video.mp4')
await promisify(execFile)(process.env.FFMPEG_PATH || 'ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=green:s=32x32:r=4:d=1', '-pix_fmt', 'yuv420p', video])
const socket = createServer()
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve))
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
  env: { ...process.env, UPLOAD_DIR: path.join(root, 'uploads'), OUTPUT_DIR: path.join(root, 'output'), PREVIEW_DIR: path.join(root, 'preview'), PREVIEW_FRAME_DIR: path.join(root, 'background') },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
server.stdout.on('data', chunk => { logs += chunk })
server.stderr.on('data', chunk => { logs += chunk })
const request = async (url, options = {}) => {
  const response = await fetch(base + url, { ...options, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`)
  return response
}
const post = async (url, body) => (await request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
try {
  let ready = false
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null) throw new Error('Web server exited: ' + logs)
    try { if ((await fetch(base, { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  assert.ok(ready, logs)
  const html = await (await request('/')).text()
  assert.ok(html.includes('PNG'))
  const styles = [...html.matchAll(/href="([^\"]+\.css[^\"]*)"/g)].map(match => match[1].replaceAll('&amp;', '&'))
  assert.ok(styles.length > 0, 'Built page must link CSS')
  const css = (await Promise.all(styles.map(async href => (await request(href)).text()))).join('\n')
  assert.ok(css.includes('.bg-primary') && css.includes('.container'), 'Theme and layout utilities must be emitted')
  await request('/editor')
  const aiPage = await (await request('/ai')).text()
  assert.ok(aiPage.includes('https://sprite.cloudish.cloud/mcp'))
  const skillZip = unzipSync(Buffer.from(await (await request('/downloads/tosprite-skill.zip')).arrayBuffer()))
  const skillSource = await readFile('skills/tosprite/SKILL.md', 'utf8')
  assert.equal(Buffer.from(skillZip['tosprite/SKILL.md']).toString('utf8'), skillSource)
  assert.equal(await (await request('/downloads/tosprite/SKILL.md')).text(), skillSource)
  const uploadForm = new FormData()
  uploadForm.set('video', new Blob([await readFile(video)], { type: 'video/mp4' }), 'video.mp4')
  const uploaded = await (await request('/api/upload', { method: 'POST', body: uploadForm })).json()
  assert.equal(uploaded.success, true)
  assert.equal(uploaded.width, 32)
  const options = { removeBackground: false, backgroundRemovalMode: 'chromakey', backgroundRemovalStrength: 0, chromaKey: { color: '#008000', similarity: 0.2, blend: 0.1 } }
  const body = { videoId: uploaded.videoId, frameSettings: { startTime: 0, endTime: 1, fps: 4, maxFrames: 4 }, ...options }
  const preview = await post('/api/preview', body)
  assert.equal(preview.frameCount, 4)
  await request(preview.frameUrls[0])
  for (const format of ['sprite', 'zip']) {
    const result = await post('/api/process', { ...body, previewId: preview.previewId,
      frameSequence: [{ frameIndex: 3, offsetX: 0, offsetY: 0 }, { frameIndex: 0, offsetX: 0, offsetY: 0 }],
      outputOptions: { ...options, format, spriteColumns: 2, spriteRows: 0, imageFormat: 'png', quality: 90 },
    })
    assert.equal(result.frameCount, 2)
    const download = Buffer.from(await (await request(`/api/download/${result.downloadId}`)).arrayBuffer())
    if (format === 'zip') assert.equal(Object.keys(unzipSync(download)).length, 2)
    else assert.equal((await sharp(download).metadata()).width, 64)
  }
  console.log('Web production smoke passed: HTML/CSS, Skill ZIP/source, editor, upload, preview, sprite and ZIP downloads.')
} catch (error) {
  console.error(logs)
  throw error
} finally {
  if (server.exitCode === null) {
    const closed = new Promise(resolve => server.once('close', resolve))
    server.kill()
    await closed
  }
}
