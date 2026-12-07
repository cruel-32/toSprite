import sharp from 'sharp'

/** Two transparent frames with unequal delays and infinite looping. */
export async function animatedGifFixture() {
  const width = 16, height = 16
  const data = Buffer.alloc(width * height * 2 * 4)
  for (let frame = 0; frame < 2; frame++) {
    for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) {
      data.set(frame === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255], ((frame * height + y) * width + x) * 4)
    }
  }
  return sharp(data, { raw: { width, height: height * 2, channels: 4, pageHeight: height } }).gif({ delay: [100, 300], loop: 0 }).toBuffer()
}
