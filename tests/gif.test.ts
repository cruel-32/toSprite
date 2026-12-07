import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import sharp from 'sharp'
import { SpriteService } from '../mcp/service'
import { createGifPlayback, getVideoInfo } from '../lib/ffmpeg'
import { ffprobePath } from '../lib/media-binaries'
import { animatedGifFixture } from './gif-fixture.mjs'

test('GIF retains one-cycle timing, alpha, crop and all frames through extraction', async () => {
  await mkdir('tmp', { recursive: true })
  const root = await mkdtemp(path.resolve('tmp', 'gif-test-'))
  const data = await animatedGifFixture()
  const file = path.join(root, 'animation.GIF')
  await writeFile(file, data)
  const service = new SpriteService(root, path.join(root, 'output'))
  const asset = await service.inspect('animation.GIF')
  assert.equal(asset.kind, 'video')
  assert.ok(Math.abs(asset.duration! - 0.4) < 0.02, `duration=${asset.duration}`)
  const uploaded = await service.upload('animation.gif', data)
  assert.equal(uploaded.kind, 'video')
  const extracted = await service.extract(asset.id, { startTime: 0, endTime: 0.4, fps: 10, maxFrames: 10 })
  assert.equal(extracted.frameCount, 4)
  for (let i = 0; i < 4; i++) {
    const pixels = await sharp(extracted.frames[i].path).ensureAlpha().raw().toBuffer()
    assert.equal(pixels[3], 0)
    assert.deepEqual([...pixels.subarray((8 * 16 + 8) * 4, (8 * 16 + 8) * 4 + 4)], i === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255])
  }
  const crop = await service.extract(asset.id, { startTime: 0.1, endTime: 0.4, fps: 10, maxFrames: 2 }, { x: 4, y: 4, width: 8, height: 8 })
  assert.equal(crop.frameCount, 2)
  assert.equal(crop.frames[0].width, 8)
  const playback = path.join(root, 'playback.webm')
  await createGifPlayback(file, playback)
  const info = await getVideoInfo(playback)
  assert.equal(info.width, 16)
  assert.equal(info.height, 16)
  assert.ok(Math.abs(info.duration - 0.4) < 0.02, `Playback timing changed: ${info.duration}`)
  const { stdout } = await promisify(execFile)(ffprobePath(), ['-v', 'quiet', '-show_streams', '-of', 'json', playback])
  assert.equal(JSON.parse(stdout).streams[0].tags.alpha_mode, '1')
})
