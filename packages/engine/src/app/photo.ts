import {moods} from '../studio/rig-light.ts'
import {solidBackdrop} from '../studio/stage.ts'
import {preference} from './preferences.ts'
import {Vector2} from 'three'
import type {CaptureOptions, PhotoHost} from '../types/H1.ts'

// Render at the camera aspect, including when the reference grid is using
// the full canvas. The live buffer must survive a failed still as well.
export function photo(ctx: PhotoHost, max = Infinity, square = false, transparent = false, res = 0): HTMLCanvasElement {
  const {renderer, cropGate} = ctx.stage
  if (!res && !(cropGate && ctx.dom?.references?.active)) return drawPhoto(ctx, max, square, transparent)
  const before = renderer.getSize(new Vector2()),
    ratio = renderer.getPixelRatio()
  const aspect = cropGate || before.x / before.y
  const w = res || renderer.domElement.width,
    h = res || renderer.domElement.height
  const width = Math.max(1, Math.round(Math.min(w, h * aspect)))
  const height = Math.max(1, Math.round(Math.min(h, w / aspect)))
  try {
    renderer.setDrawingBufferSize(width, height, 1)
    return drawPhoto(ctx, max, square, transparent)
  } finally {
    renderer.setDrawingBufferSize(before.x, before.y, ratio)
  }
}

// Match the stage's elliptical CSS background when capturing transparent WebGL.
function drawPhoto(ctx: PhotoHost, max: number, square: boolean, transparent: boolean): HTMLCanvasElement {
  const {stage} = ctx
  stage.render({studioOnly: true})
  const image = stage.renderer.domElement,
    w = image.width,
    h = image.height
  const scale = Math.min(1, max / Math.max(w, h))
  const out = document.createElement('canvas')
  out.width = square ? max : Math.round(w * scale)
  out.height = square ? max : Math.round(h * scale)
  const g = out.getContext('2d')!
  if (!transparent) paintBackground(ctx, g, out)
  if (square && (stage.cropGate || (ctx.isolatedHands && w < h))) {
    const fit = max / Math.max(w, h),
      width = w * fit,
      height = h * fit
    g.drawImage(image, (max - width) * 0.5, (max - height) * 0.5, width, height)
  } else if (square) {
    const n = Math.min(w, h)
    g.drawImage(image, 0.5 * (w - n), 0.5 * (h - n), n, n, 0, 0, max, max)
  } else g.drawImage(image, 0, 0, out.width, out.height)
  return out
}
function paintBackground(ctx: PhotoHost, g: CanvasRenderingContext2D, out: HTMLCanvasElement): void {
  const look = ctx.s.look,
    color = solidBackdrop(look)
  if (color) {
    g.fillStyle = color
    g.fillRect(0, 0, out.width, out.height)
    return
  }
  const bg = moods[look.light].bg
  const [_, tx, ty] = bg.match(/at (\d+)% (\d+)%/)!
  const cx = +tx * 0.01 * out.width,
    cy = +ty * 0.01 * out.height
  const rx = Math.SQRT2 * Math.max(cx, out.width - cx),
    ry = Math.SQRT2 * Math.max(cy, out.height - cy)
  g.save()
  g.scale(1, ry / rx)
  const blend = g.createRadialGradient(cx, (cy * rx) / ry, 0, cx, (cy * rx) / ry, rx)
  for (const [i, [, hex, f]] of [...bg.matchAll(/(#[\da-f]+)(?: (\d+)%)?/gi)].entries())
    blend.addColorStop(f ? Number(f) * 0.01 : 0, hex)
  g.fillStyle = blend
  g.fillRect(0, 0, out.width, (out.height * rx) / ry)
  g.restore()
}
export function thumbnail(ctx: PhotoHost): string {
  try {
    return photo(ctx, 240, true).toDataURL('image/jpeg', 0.88)
  } finally {
    if (ctx.dom?.references?.active) ctx.stage.render()
  }
}
export function capture(
  ctx: PhotoHost,
  {size = preference('captureSize'), transparent = preference('transparentPNG')}: CaptureOptions = {},
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const {stage} = ctx,
      {renderer} = stage
    const res = [2048, 3840, 6144].includes(size) ? Math.min(size, renderer.capabilities.maxTextureSize) : 0
    const floors = stage.floors || [stage.floor.floor],
      show = floors.map(floor => floor.visible)
    try {
      if (transparent) for (const floor of floors) floor.visible = false
      const canvas = photo(ctx, Infinity, false, transparent, res)
      canvas.toBlob(v => (v ? resolve(v) : reject(Error('PNG encoding failed'))), 'image/png')
    } finally {
      floors.forEach((floor, i) => (floor.visible = show[i]))
      stage.render()
    }
  })
}
