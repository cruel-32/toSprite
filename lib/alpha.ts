/**
 * Post-processes a soft alpha matte from a background-removal model: values
 * below the cutoff (faint leftover background) are crushed to fully
 * transparent, and everything above is pushed toward fully opaque. This
 * trades soft edge blending for a cleaner, more decisive cutout.
 *
 * `strength` is 0-100. 0 leaves the alpha channel untouched.
 *
 * Works on any RGBA-interleaved byte buffer (browser Canvas ImageData.data,
 * or a raw Buffer from sharp) since Buffer is a Uint8Array.
 */
export function sharpenAlphaChannel(data: Uint8Array | Uint8ClampedArray, strength: number): void {
  const t = Math.max(0, Math.min(100, strength)) / 100
  if (t === 0) return

  const cutoff = t * 255 * 0.6
  const exponent = 1 - t * 0.5

  for (let i = 3; i < data.length; i += 4) {
    const a = data[i]
    if (a <= cutoff) {
      data[i] = 0
    } else {
      const normalized = (a - cutoff) / (255 - cutoff)
      data[i] = Math.round(255 * Math.pow(normalized, exponent))
    }
  }
}
