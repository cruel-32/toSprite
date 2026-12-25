import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { unzipSync } from 'fflate'
import { animatedGifFixture } from './gif-fixture.mjs'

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
  env: { ...process.env, UPLOAD_DIR: path.join(root, 'uploads'), OUTPUT_DIR: path.join(root, 'output'), PREVIEW_DIR: path.join(root, 'preview'), PREVIEW_FRAME_DIR: path.join(root, 'background'), TRIM_VIDEO_DIR: path.join(root, 'trim-video'), DB_PATH: path.join(root, 'tosprite.db'), OPERATOR_EMAILS: 'cshee8508@gmail.com', OPERATOR_PASSWORD: 'smoke-operator-pass', COOKIE_SECURE: 'false' },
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
  assert.equal(uploaded.sourceFormat, 'video')
  assert.equal(uploaded.width, 32)
  const videoHead = await request(`/api/upload/${uploaded.videoId}`, { method: 'HEAD' })
  assert.equal(videoHead.headers.get('x-source-format'), 'video')
  for (const [format, expectedMime] of [['mp4', 'video/mp4'], ['webm', 'video/webm'], ['mov', 'video/quicktime'], ['gif', 'image/gif']]) {
    const trimmedRes = await request('/api/trim-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId: uploaded.videoId, startTime: 0.25, endTime: 0.75, format, crop: { x: 4, y: 4, width: 16, height: 16 } }),
    })
    assert.equal(trimmedRes.headers.get('content-type'), expectedMime)
    const trimmedPath = path.join(root, `trimmed.${format}`)
    await writeFile(trimmedPath, Buffer.from(await trimmedRes.arrayBuffer()))
    const { stdout: trimmedProbe } = await promisify(execFile)(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', trimmedPath])
    const probeData = JSON.parse(trimmedProbe)
    const trimmedDuration = parseFloat(probeData.format.duration)
    assert.ok(Math.abs(trimmedDuration - 0.5) < 0.15, `Unexpected trimmed ${format} duration: ${trimmedDuration}`)
    const videoStream = probeData.streams.find(s => s.codec_type === 'video')
    assert.equal(videoStream.width, 16)
    assert.equal(videoStream.height, 16)
  }
  const invalidFormatRes = await fetch(base + '/api/trim-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId: uploaded.videoId, startTime: 0, endTime: 0.5, format: 'avi' }),
  })
  assert.equal(invalidFormatRes.status, 400)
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
  const gifForm = new FormData()
  gifForm.set('video', new Blob([await animatedGifFixture()], { type: 'image/gif' }), 'animation.GIF')
  const gif = await (await request('/api/upload', { method: 'POST', body: gifForm })).json()
  assert.equal(gif.success, true)
  assert.equal(gif.sourceFormat, 'gif')
  assert.ok(Math.abs(gif.duration - 0.4) < 0.02)
  const gifHead = await request(`/api/upload/${gif.videoId}`, { method: 'HEAD' })
  assert.equal(gifHead.headers.get('x-source-format'), 'gif')
  const gifTrimRes = await fetch(base + '/api/trim-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId: gif.videoId, startTime: 0, endTime: 0.2 }),
  })
  assert.equal(gifTrimRes.status, 400)
  const playback = await request(gif.videoUrl)
  assert.equal(playback.headers.get('content-type'), 'video/webm')
  const playbackBytes = Buffer.from(await playback.arrayBuffer())
  assert.ok(playbackBytes.length > 0)
  const seek = await request(gif.videoUrl, { headers: { Range: 'bytes=0-31' } })
  assert.equal(seek.status, 206)
  assert.deepEqual(Buffer.from(await seek.arrayBuffer()), playbackBytes.subarray(0, 32))
  const gifBody = { videoId: gif.videoId, frameSettings: { startTime: 0, endTime: 0.4, fps: 10, maxFrames: 10 }, ...options }
  const gifPreview = await post('/api/preview', gifBody)
  assert.equal(gifPreview.frameCount, 4)
  for (const frameUrl of gifPreview.frameUrls) {
    const frame = await (await request(frameUrl)).arrayBuffer()
    const pixels = await sharp(Buffer.from(frame)).ensureAlpha().raw().toBuffer()
    assert.equal(pixels[3], 0, 'GIF transparency must survive preview extraction')
  }
  for (const format of ['sprite', 'zip']) {
    const result = await post('/api/process', { ...gifBody, crop: { x: 0, y: 0, width: 12, height: 12 }, outputOptions: { ...options, format, spriteColumns: 2, spriteRows: 0, imageFormat: 'png', quality: 90 } })
    assert.equal(result.frameCount, 4)
    const bytes = Buffer.from(await (await request(`/api/download/${result.downloadId}`)).arrayBuffer())
    const image = format === 'sprite' ? bytes : unzipSync(bytes)['frame_0001.png']
    const metadata = await sharp(image).metadata()
    assert.equal(metadata.width, format === 'sprite' ? 24 : 12)
    assert.equal((await sharp(image).ensureAlpha().raw().toBuffer())[3], 0)
  }
  const invalidGif = new FormData()
  invalidGif.set('video', new Blob(['invalid gif'], { type: 'image/gif' }), 'broken.gif')
  const invalidResponse = await fetch(base + '/api/upload', { method: 'POST', body: invalidGif })
  assert.equal((await invalidResponse.json()).success, false)
  // Operator auth & DB management smoke
  const anonMe = await (await request('/api/auth/me')).json()
  assert.equal(anonMe.authenticated, false)
  assert.ok(typeof anonMe.maxFileSize === 'number')
  const loginRes = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'cshee8508@gmail.com', password: 'smoke-operator-pass' }),
  })
  const cookie = loginRes.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie, 'Operator login must set session cookie')
  const authMe = await (await request('/api/auth/me', { headers: { Cookie: cookie } })).json()
  assert.equal(authMe.authenticated, true)
  assert.equal(authMe.operator.email, 'cshee8508@gmail.com')
  assert.equal(authMe.maxFileSize, null)
  const opList = await (await request('/api/operators', { headers: { Cookie: cookie } })).json()
  assert.ok(opList.operators.some(o => o.email === 'cshee8508@gmail.com'))
  console.log('Web production smoke passed: HTML/CSS, Skill downloads, video/GIF upload, seek, alpha, crop, sprite, ZIP downloads, and operator auth.')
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
