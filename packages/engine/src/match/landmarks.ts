// Finds the 478 points of MediaPipe's face mesh in a picture (Apache-2.0, in the engine's own page; no
// picture leaves the machine). The fit runs it on the reference and on its own render alike, so what the
// model gets wrong about both cancels out.
import {OTHER_SIDE, type Face, type Point} from './face-points.ts'
import type {Box} from './mask.ts'
interface FaceMesh {
  setOptions(options: Record<string, unknown>): void
  onResults(listen: (result: {multiFaceLandmarks?: {x: number; y: number; z: number}[][]}) => void): void
  initialize(): Promise<void>
  send(input: {image: HTMLCanvasElement}): Promise<void>
}

let started: Promise<(image: HTMLCanvasElement) => Promise<{x: number; y: number; z: number}[] | undefined>> | undefined

async function start() {
  const {files, script} = await import('./face-finder-files.ts')
  const absolute = (url: string) => new URL(url, import.meta.url).href
  const page = window as {FaceMesh?: new (config: {locateFile: (name: string) => string}) => FaceMesh}
  await new Promise<void>((done, fail) => {
    const element = document.createElement('script')
    element.src = absolute(script)
    element.onload = () => done()
    element.onerror = () => fail(Error('The face finder did not load.'))
    document.head.append(element)
  })
  if (!page.FaceMesh) throw Error('The face finder did not start.')
  const mesh = new page.FaceMesh({locateFile: name => absolute(files[name] ?? name)})
  const nobody = document.createElement('canvas')
  nobody.width = nobody.height = 64
  nobody.getContext('2d')?.fillRect(0, 0, 64, 64)
  let found: {x: number; y: number; z: number}[] | undefined
  mesh.setOptions({staticImageMode: true, maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: 0.4})
  mesh.onResults(result => (found = result.multiFaceLandmarks?.[0]))
  await mesh.initialize()
  return async (image: HTMLCanvasElement) => {
    // The points are drawn towards those of the picture before, unless there was no face in it. The second
    // look starts from the first one's face instead of from the detector's box, which is closer.
    await mesh.send({image: nobody})
    for (let i = 0; i < 2; i++) {
      found = undefined
      await mesh.send({image})
    }
    return found
  }
}

const EDGE = 640

type Source = CanvasImageSource & {readonly width: number; readonly height: number}

function cut(source: Source, {left, top, right, bottom}: Box, backdrop: string) {
  const size = Math.max(right - left, bottom - top),
    scale = EDGE / size
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = EDGE
  const g = canvas.getContext('2d')!
  g.fillStyle = backdrop
  g.fillRect(0, 0, EDGE, EDGE)
  g.imageSmoothingQuality = 'high'
  const x = (left + right - size) / 2,
    y = (top + bottom - size) / 2
  g.drawImage(source, -x * scale, -y * scale, source.width * scale, source.height * scale)
  return {canvas, x, y, scale}
}

function mirrored(source: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const g = canvas.getContext('2d')!
  g.translate(source.width, 0)
  g.scale(-1, 1)
  g.drawImage(source, 0, 0)
  return canvas
}

/**
 * The face in this part of a picture, or null. Looks twice: once for the head, then closely at the face, there
 * also in the mirror. What the finder gets wrong differently on the left and on the right cancels out.
 */
export async function findFace(source: Source, area: Box, backdrop = '#c8c8c8'): Promise<Face | null> {
  started ??= start().catch(error => {
    started = undefined
    throw error
  })
  const detect = await started
  let box = area,
    face: Face | null = null
  for (let look = 0; look < 2; look++) {
    const {canvas, x, y, scale} = cut(source, box, backdrop)
    const found = await detect(canvas)
    if (!found) break
    if (look === 1) {
      const other = await detect(mirrored(canvas))
      if (other)
        for (const [i, p] of found.entries()) {
          const q = other[OTHER_SIDE[i]!]!
          found[i] = {x: (p.x + 1 - q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2}
        }
    }
    const points = found.map((p): Point => [x + (p.x * EDGE) / scale, y + (p.y * EDGE) / scale])
    // The mesh is in proportion in all three axes, so its cheeks give the turn of the head.
    const [a, b] = [found[234]!, found[454]!]
    face = {points, turn: (Math.atan2(a.z - b.z, b.x - a.x) * 180) / Math.PI}
    const xs = points.map(p => p[0]),
      ys = points.map(p => p[1])
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const pad = 0.35 * Math.max(right - left, bottom - top)
    box = {left: left - pad, right: right + pad, top: top - pad, bottom: bottom + pad}
  }
  return face
}
