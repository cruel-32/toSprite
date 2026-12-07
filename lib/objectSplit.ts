/**
 * Alpha-channel based image analysis for the PNG object-splitter tool:
 * finding the bounding box of non-transparent content (for trimming), and
 * grouping disjoint opaque regions into separate objects (for splitting).
 * Pure functions over `ImageData` — no canvas/DOM dependency, so they're
 * reusable from any rendering context.
 */

export interface ObjectBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface SplitOptions {
  /** 0-255. Pixels with alpha above this are treated as opaque content. */
  alphaThreshold?: number
  /** Pixels this close to each other (in the opacity mask) are grouped into
   * the same object, so thin gaps (antialiasing, limbs) don't split one
   * object into several. */
  gapTolerance?: number
  /** Components with fewer opaque pixels than this are discarded as noise. */
  minArea?: number
  /** Extra pixels added around each detected object's tight bounding box. */
  padding?: number
}

const DEFAULT_ALPHA_THRESHOLD = 10
// Splitting needs a much stricter cutoff than trimming: two adjacent but
// visually separate elements are often joined by a thin anti-aliased seam
// where alpha never quite reaches 0 (e.g. dips to ~20/255 instead of 0
// between two shapes drawn close together). A low threshold treats that
// seam as opaque and bridges the two into one connected component before
// gapTolerance's dilation even runs - so raising gapTolerance can't undo it,
// since dilation only ever adds more bridging, never removes an existing
// one. 128 (50%) rejects that kind of anti-aliasing bleed while still
// keeping genuinely solid content.
const DEFAULT_SPLIT_ALPHA_THRESHOLD = 128
const DEFAULT_GAP_TOLERANCE = 3
const DEFAULT_MIN_AREA = 9
const DEFAULT_PADDING = 1

export interface PixelImage {
  data: Uint8ClampedArray | Uint8Array
  width: number
  height: number
}

function buildOpacityMask(imageData: PixelImage, alphaThreshold: number): Uint8Array {
  const { data, width, height } = imageData
  const mask = new Uint8Array(width * height)
  for (let i = 0, p = 3; i < mask.length; i++, p += 4) {
    mask[i] = data[p] > alphaThreshold ? 1 : 0
  }
  return mask
}

/**
 * Separable box dilation: grows every opaque pixel outward by `radius` in a
 * square neighborhood. Done as a horizontal pass then a vertical pass
 * (O(width*height*radius)) instead of a full 2D window scan
 * (O(width*height*radius^2)).
 */
function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask.slice()

  const horizontal = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width
    for (let x = 0; x < width; x++) {
      const xStart = Math.max(0, x - radius)
      const xEnd = Math.min(width - 1, x + radius)
      let found = 0
      for (let xx = xStart; xx <= xEnd; xx++) {
        if (mask[rowOffset + xx]) { found = 1; break }
      }
      horizontal[rowOffset + x] = found
    }
  }

  const result = new Uint8Array(width * height)
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const yStart = Math.max(0, y - radius)
      const yEnd = Math.min(height - 1, y + radius)
      let found = 0
      for (let yy = yStart; yy <= yEnd; yy++) {
        if (horizontal[yy * width + x]) { found = 1; break }
      }
      result[y * width + x] = found
    }
  }

  return result
}

/** 4-connectivity connected-component labeling via iterative BFS (flat array
 * queue with a head pointer, to avoid both recursion depth limits and the
 * O(n) cost of Array.shift()). Returns a label per pixel (0 = not opaque). */
function labelComponents(mask: Uint8Array, width: number, height: number): { labels: Int32Array; count: number } {
  const labels = new Int32Array(width * height)
  let nextLabel = 0
  const queue = new Int32Array(width * height)

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start] !== 0) continue

    nextLabel++
    let head = 0
    let tail = 0
    queue[tail++] = start
    labels[start] = nextLabel

    while (head < tail) {
      const idx = queue[head++]
      const x = idx % width
      const y = (idx / width) | 0

      if (x > 0) {
        const n = idx - 1
        if (mask[n] && labels[n] === 0) { labels[n] = nextLabel; queue[tail++] = n }
      }
      if (x < width - 1) {
        const n = idx + 1
        if (mask[n] && labels[n] === 0) { labels[n] = nextLabel; queue[tail++] = n }
      }
      if (y > 0) {
        const n = idx - width
        if (mask[n] && labels[n] === 0) { labels[n] = nextLabel; queue[tail++] = n }
      }
      if (y < height - 1) {
        const n = idx + width
        if (mask[n] && labels[n] === 0) { labels[n] = nextLabel; queue[tail++] = n }
      }
    }
  }

  return { labels, count: nextLabel }
}

/** Whether the image has any non-fully-opaque pixel. Formats without an
 * alpha channel (e.g. a JPEG decoded onto a canvas) always come back fully
 * opaque, which is the signal that background removal needs to run before
 * trim/split can do anything useful. */
export function hasTransparency(imageData: PixelImage): boolean {
  const { data } = imageData
  for (let p = 3; p < data.length; p += 4) {
    if (data[p] < 255) return true
  }
  return false
}

/** Bounding box of all non-transparent pixels, for trimming empty margins.
 * Returns null if the image has no opaque pixels at all. */
export function findContentBounds(imageData: PixelImage, alphaThreshold = DEFAULT_ALPHA_THRESHOLD): ObjectBounds | null {
  const { data, width, height } = imageData
  let minX = width, minY = height, maxX = -1, maxY = -1

  for (let y = 0; y < height; y++) {
    let rowHasContent = false
    const rowOffset = y * width
    for (let x = 0; x < width; x++) {
      if (data[(rowOffset + x) * 4 + 3] > alphaThreshold) {
        rowHasContent = true
        if (x < minX) minX = x
        if (x > maxX) maxX = x
      }
    }
    if (rowHasContent) {
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  if (maxX < minX || maxY < minY) return null
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

/** Groups disjoint opaque regions into separate objects. Returned in reading
 * order (top-to-bottom, then left-to-right). */
export function splitIntoObjects(imageData: PixelImage, options: SplitOptions = {}): ObjectBounds[] {
  const {
    alphaThreshold = DEFAULT_SPLIT_ALPHA_THRESHOLD,
    gapTolerance = DEFAULT_GAP_TOLERANCE,
    minArea = DEFAULT_MIN_AREA,
    padding = DEFAULT_PADDING,
  } = options
  const { width, height } = imageData

  const mask = buildOpacityMask(imageData, alphaThreshold)
  const dilated = dilateMask(mask, width, height, gapTolerance)
  const { labels } = labelComponents(dilated, width, height)

  // Bounding box + pixel count per label, computed from the *original*
  // (non-dilated) opaque pixels only, so the gap-tolerance dilation affects
  // which pixels get grouped together but never inflates the resulting box.
  const bounds = new Map<number, { minX: number; minY: number; maxX: number; maxY: number; count: number }>()
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x
      if (!mask[idx]) continue
      const label = labels[idx]
      let b = bounds.get(label)
      if (!b) {
        b = { minX: x, minY: y, maxX: x, maxY: y, count: 0 }
        bounds.set(label, b)
      }
      if (x < b.minX) b.minX = x
      if (x > b.maxX) b.maxX = x
      if (y < b.minY) b.minY = y
      if (y > b.maxY) b.maxY = y
      b.count++
    }
  }

  const objects: ObjectBounds[] = []
  for (const b of bounds.values()) {
    if (b.count < minArea) continue
    const x = Math.max(0, b.minX - padding)
    const y = Math.max(0, b.minY - padding)
    const maxX = Math.min(width - 1, b.maxX + padding)
    const maxY = Math.min(height - 1, b.maxY + padding)
    objects.push({ x, y, width: maxX - x + 1, height: maxY - y + 1 })
  }

  objects.sort((a, b) => a.y - b.y || a.x - b.x)
  return objects
}
