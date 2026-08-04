import type { CropArea } from './types'

export const MIN_CROP_SIZE = 10

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

export function clampCrop(crop: CropArea, videoWidth: number, videoHeight: number): CropArea {
  const width = Math.max(MIN_CROP_SIZE, Math.min(crop.width, videoWidth))
  const height = Math.max(MIN_CROP_SIZE, Math.min(crop.height, videoHeight))
  const x = Math.max(0, Math.min(crop.x, videoWidth - width))
  const y = Math.max(0, Math.min(crop.y, videoHeight - height))
  return { x, y, width, height }
}

/** Applies a partial change (e.g. from a number input) honoring aspect ratio lock. */
export function applyCropPatch(
  prev: CropArea,
  patch: Partial<CropArea>,
  videoWidth: number,
  videoHeight: number,
  lockAspectRatio: boolean
): CropArea {
  const aspectRatio = videoWidth / videoHeight
  const updated = { ...prev, ...patch }

  updated.width = Math.max(MIN_CROP_SIZE, Math.min(updated.width, videoWidth))
  updated.height = Math.max(MIN_CROP_SIZE, Math.min(updated.height, videoHeight))

  // Position vs. size clamps are interdependent (x is only valid up to
  // videoWidth - width), so which one to defer to depends on which the user
  // actually just edited. Each number input commits independently — typing a
  // new x while width is still full-frame must not silently snap x back to 0;
  // it should shrink width to fit the requested x instead (and vice versa for
  // y/height), otherwise the position the user just typed gets discarded.
  if (patch.x !== undefined) {
    updated.x = Math.max(0, Math.min(updated.x, videoWidth - MIN_CROP_SIZE))
    updated.width = Math.min(updated.width, videoWidth - updated.x)
  } else {
    updated.x = Math.max(0, Math.min(updated.x, videoWidth - updated.width))
  }

  if (patch.y !== undefined) {
    updated.y = Math.max(0, Math.min(updated.y, videoHeight - MIN_CROP_SIZE))
    updated.height = Math.min(updated.height, videoHeight - updated.y)
  } else {
    updated.y = Math.max(0, Math.min(updated.y, videoHeight - updated.height))
  }

  if (lockAspectRatio && patch.width !== undefined) {
    updated.height = Math.round(updated.width / aspectRatio)
    if (updated.y + updated.height > videoHeight) {
      updated.height = videoHeight - updated.y
      updated.width = Math.round(updated.height * aspectRatio)
    }
  }

  if (lockAspectRatio && patch.height !== undefined) {
    updated.width = Math.round(updated.height * aspectRatio)
    if (updated.x + updated.width > videoWidth) {
      updated.width = videoWidth - updated.x
      updated.height = Math.round(updated.width / aspectRatio)
    }
  }

  return clampCrop(updated, videoWidth, videoHeight)
}

/** Translates the crop rectangle by a delta expressed in source-video pixels. */
export function moveCrop(
  crop: CropArea,
  dx: number,
  dy: number,
  videoWidth: number,
  videoHeight: number
): CropArea {
  return {
    ...crop,
    x: Math.max(0, Math.min(crop.x + dx, videoWidth - crop.width)),
    y: Math.max(0, Math.min(crop.y + dy, videoHeight - crop.height)),
  }
}

/** Resizes the crop rectangle by dragging one of its 8 handles, delta in source-video pixels. */
export function resizeCrop(
  crop: CropArea,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  videoWidth: number,
  videoHeight: number,
  lockAspectRatio: boolean
): CropArea {
  const aspectRatio = videoWidth / videoHeight
  let { x, y, width, height } = crop

  const affectsLeft = handle.includes('w')
  const affectsRight = handle.includes('e')
  const affectsTop = handle.includes('n')
  const affectsBottom = handle.includes('s')

  if (affectsLeft) {
    const newX = Math.max(0, Math.min(x + dx, x + width - MIN_CROP_SIZE))
    width += x - newX
    x = newX
  }
  if (affectsRight) {
    width = Math.max(MIN_CROP_SIZE, Math.min(width + dx, videoWidth - x))
  }
  if (affectsTop) {
    const newY = Math.max(0, Math.min(y + dy, y + height - MIN_CROP_SIZE))
    height += y - newY
    y = newY
  }
  if (affectsBottom) {
    height = Math.max(MIN_CROP_SIZE, Math.min(height + dy, videoHeight - y))
  }

  if (lockAspectRatio) {
    if (handle === 'n' || handle === 's') {
      width = Math.round(height * aspectRatio)
    } else {
      height = Math.round(width / aspectRatio)
    }

    // Keep the edge opposite the dragged handle anchored in place
    if (affectsLeft) x = crop.x + crop.width - width
    if (affectsTop) y = crop.y + crop.height - height

    if (x < 0) { width += x; x = 0 }
    if (y < 0) { height += y; y = 0 }
    if (x + width > videoWidth) width = videoWidth - x
    if (y + height > videoHeight) height = videoHeight - y
  }

  return clampCrop({ x, y, width, height }, videoWidth, videoHeight)
}
