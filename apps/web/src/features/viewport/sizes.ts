// Frame sizes for a viewport of w × h CSS pixels. Draft (while dragging) and
// full (when the gesture settles) frames share one exact aspect ratio, so the
// daemon never has to resize its page between them (see Session.setViewport).

export interface FrameSizes {
  draft: {width: number; height: number}
  full: {width: number; height: number}
  /** CSS size the image is drawn at (≥ the viewport, cropped by at most a few px). */
  css: {width: number; height: number}
}

export const MAX_SIDE = 2048

export function frameSizes(cssWidth: number, cssHeight: number, dpr = 1): FrameSizes {
  const ux = Math.max(8, Math.ceil(cssWidth / 8))
  const uy = Math.max(8, Math.ceil(cssHeight / 8))
  let k = dpr >= 1.5 ? 12 : 8
  while (k > 4 && Math.max(ux, uy) * k > MAX_SIDE) k -= 4
  return {
    draft: {width: ux * 4, height: uy * 4},
    full: {width: ux * k, height: uy * k},
    css: {width: ux * 8, height: uy * 8},
  }
}
