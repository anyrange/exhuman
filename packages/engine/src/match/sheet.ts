// Draws the comparison: the faces side by side, then each view as reference, character and outlines.
import type {Outlook} from './body.ts'
import type {Face} from './face-points.ts'
import type {Mask} from './mask.ts'
import type {Placement} from './project.ts'
import {gridHeight} from './body.ts'
import {canvasOf, type Shot} from './stage.ts'

export interface FacePanel {
  readonly wanted: {readonly canvas: HTMLCanvasElement; readonly face: Face}
  readonly drawn: {readonly canvas: HTMLCanvasElement; readonly face: Face}
}
export interface ViewPanel {
  readonly view: Outlook
  readonly source: HTMLCanvasElement
  /** From the grid to the source picture. */
  readonly from: {readonly x: number; readonly y: number; readonly scale: number}
  readonly shot: Shot
  readonly drawn: Mask
  readonly placement: Placement
}

const TALL = 520
const FACE = 640
const BACK = '#c9ccce'

/** Red is only in the reference, blue only on the character, dark in both. */
function outlines(wanted: Mask, drawn: Mask): HTMLCanvasElement {
  const {canvas, g} = canvasOf(wanted.width, wanted.height)
  const image = g.createImageData(wanted.width, wanted.height)
  for (let i = 0; i < wanted.data.length; i++) {
    const kind = wanted.data[i]! + 2 * drawn.data[i]!
    const color = kind === 3 ? [51, 56, 59] : kind === 1 ? [210, 69, 58] : kind === 2 ? [47, 111, 208] : null
    if (color) image.data.set([...color, 255], 4 * i)
  }
  g.putImageData(image, 0, 0)
  return canvas
}

function drawFace(g: CanvasRenderingContext2D, {canvas, face}: FacePanel['wanted'], x: number, size: number) {
  const [a, b] = [face.points[168]!, face.points[152]!]
  const length = Math.hypot(a[0] - b[0], a[1] - b[1]),
    k = (0.42 * size) / length
  const [cx, cy] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.12 * length]
  g.save()
  g.beginPath()
  g.rect(x, 0, size, size)
  g.clip()
  g.drawImage(canvas, x + size / 2 - cx * k, size / 2 - cy * k, canvas.width * k, canvas.height * k)
  g.restore()
}

export async function drawSheet(faces: FacePanel | null, views: ReadonlyArray<ViewPanel>): Promise<string> {
  const k = TALL / gridHeight
  const widths = views.map(({view}) => Math.round(view.width * k * 0.86))
  const total = Math.max(faces ? 2 * FACE : 0, 3 * widths.reduce((sum, w) => sum + w, 0))
  const top = faces ? FACE : 0,
    tall = top + (views.length ? TALL : 0)
  const {canvas, g} = canvasOf(total, tall)
  g.fillStyle = BACK
  g.fillRect(0, 0, total, tall)
  let x = (total - 2 * FACE) / 2
  if (faces)
    for (const panel of [faces.wanted, faces.drawn]) {
      drawFace(g, panel, x, FACE)
      x += FACE
    }
  x = 0
  for (const [i, {view, source, from, shot, drawn, placement}] of views.entries()) {
    const width = widths[i]!,
      shift = (width - view.width * k) / 2
    const panel = (draw: () => void) => {
      g.save()
      g.beginPath()
      g.rect(x, top, width, TALL)
      g.clip()
      g.translate(x + shift, top)
      g.scale(k, k)
      draw()
      g.restore()
      x += width
    }
    panel(() =>
      g.drawImage(
        source,
        -from.x / from.scale,
        -from.y / from.scale,
        source.width / from.scale,
        source.height / from.scale,
      ),
    )
    panel(() => {
      const s = placement.scale / shot.placement.scale
      g.drawImage(
        shot.canvas,
        placement.x - shot.placement.x * s,
        placement.y - shot.placement.y * s,
        shot.canvas.width * s,
        shot.canvas.height * s,
      )
    })
    panel(() => g.drawImage(outlines(view.wanted, drawn), 0, 0))
  }
  // An agent looks at this picture: wider only costs it more.
  const shrink = Math.min(1, 1800 / total)
  const {canvas: out, g: og} = canvasOf(total * shrink, tall * shrink)
  og.drawImage(canvas, 0, 0, out.width, out.height)
  return out.toDataURL('image/png').split(',')[1]!
}
