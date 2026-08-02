import type { ChromaKeySettings } from './types'

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const r = parseInt(clean.substring(0, 2), 16)
  const g = parseInt(clean.substring(2, 4), 16)
  const b = parseInt(clean.substring(4, 6), 16)
  return [r, g, b]
}

const MAX_DISTANCE = Math.sqrt(3 * 255 * 255)

/**
 * Client-side approximation of the server's ffmpeg chromakey+despill chain,
 * for instant preview / single-frame download without a round trip.
 *
 * Keys out pixels close to `settings.color` (with a feathered edge sized by
 * `blend`), and suppresses color spill (the key color tinting what's left,
 * e.g. green fringing on hair) on the surviving pixels near that edge.
 * Mutates `data` (an RGBA-interleaved buffer) in place.
 */
export function applyChromaKey(data: Uint8ClampedArray | Uint8Array, settings: ChromaKeySettings): void {
  const [kr, kg, kb] = hexToRgb(settings.color)
  const similarity = Math.max(0, Math.min(1, settings.similarity))
  const blend = Math.max(0.001, Math.min(1, settings.blend))
  const dominant: 0 | 1 | 2 = kg >= kr && kg >= kb ? 1 : kr >= kb ? 0 : 2

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]

    const dr = r - kr
    const dg = g - kg
    const db = b - kb
    const distance = Math.sqrt(dr * dr + dg * dg + db * db) / MAX_DISTANCE

    let alpha = 255
    if (distance <= similarity) {
      alpha = 0
    } else if (distance <= similarity + blend) {
      alpha = Math.round((255 * (distance - similarity)) / blend)
    }

    if (alpha > 0) {
      // Fade the despill effect out as pixels get further from the key color
      // so it doesn't touch the subject's actual colors.
      const closeness = Math.max(0, 1 - (distance - similarity) / (blend * 3))
      if (closeness > 0) {
        const channels: [number, number, number] = [r, g, b]
        const others = [0, 1, 2].filter(idx => idx !== dominant).map(idx => channels[idx])
        const avgOthers = (others[0] + others[1]) / 2
        if (channels[dominant] > avgOthers) {
          channels[dominant] -= (channels[dominant] - avgOthers) * closeness
          data[i] = channels[0]
          data[i + 1] = channels[1]
          data[i + 2] = channels[2]
        }
      }
    }

    data[i + 3] = Math.min(data[i + 3], alpha)
  }
}
