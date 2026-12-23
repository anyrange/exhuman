import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import {Vector2} from 'three'
import type {CropId, LightMoodId, ViewId} from '../types/stage.ts'
import type {Look, Viewpoint} from '../types/state.ts'
import * as Document from './Document.ts'
import * as EngineSession from './EngineSession.ts'
import * as Groom from './Groom.ts'
import {
  axisOf,
  compareOutlines,
  croppedOutline,
  picturedOutline,
  renderedOutline,
  type OutlineBand,
  type Pixels,
} from './outline.ts'
import * as Motion from './Motion.ts'
import {differenceOf, type AreaChange, type AreaMap} from './difference.ts'
import {paintMarks, rulerMarks, rulerScene} from './rulers.ts'
import * as Stage from './Stage.ts'
import * as Wardrobe from './Wardrobe.ts'

/** The longest edge of a drag step. The GPU takes most of its time, and the frame after the drag is full size. */
const LIVE_EDGE = 800

export type CaptureFormat = 'png' | 'jpeg' | 'webp'

export type CaptureErrorReason =
  | 'notMounted'
  | 'invalidInput'
  | 'contextUnavailable'
  | 'renderFailed'
  | 'encodeFailed'
  | 'decodeFailed'

export class CaptureError extends Schema.TaggedError<CaptureError>()('CaptureError', {
  reason: Schema.Literals([
    'notMounted',
    'invalidInput',
    'contextUnavailable',
    'renderFailed',
    'encodeFailed',
    'decodeFailed',
  ]),
  cause: Schema.Defect(),
}) {
  override get message() {
    switch (this.reason) {
      case 'notMounted':
        return 'Cannot capture before the character stage is mounted.'
      case 'invalidInput':
        return 'Invalid capture dimensions or contact sheet configuration.'
      case 'contextUnavailable':
        return 'Cannot acquire a 2D canvas context for image capture.'
      case 'renderFailed':
        return 'Failed while rendering the still frame.'
      case 'encodeFailed':
        return 'Failed to encode the captured image.'
      case 'decodeFailed':
        return 'Failed to decode a contact sheet tile image.'
    }
  }
}

export type CaptureFailure = CaptureError | Stage.StageError | Groom.GroomError | Document.EditRejected

export interface CaptureCameraInput {
  readonly position: readonly number[]
  readonly target: readonly number[]
  readonly up?: readonly number[] | undefined
}

export interface StillOptions {
  readonly view?: ViewId | null | undefined
  readonly crop?: CropId | undefined
  readonly camera?: CaptureCameraInput | undefined
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly transparent?: boolean | undefined
  readonly background?: string | undefined
  readonly format?: CaptureFormat | undefined
  readonly quality?: number | undefined
  readonly settle?: boolean | undefined
  /** Draw what live edits left (see `EngineSession.finishLive`) instead of fitting it first. */
  readonly live?: boolean | undefined
  /** Draw a scale in cm and the levels of the body over a level view. */
  readonly rulers?: boolean | undefined
}

export interface CapturedStill {
  readonly format: CaptureFormat
  readonly width: number
  readonly height: number
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly camera: Viewpoint
  readonly settling: boolean
}

export interface SheetTile {
  readonly label: string
  /** An encoded picture (PNG, JPEG or WebP). */
  readonly bytes: Uint8Array
}

export interface SheetOptions {
  readonly columns: number
  readonly tileWidth: number
  readonly tileHeight: number
  readonly background?: string | undefined
  readonly label?: boolean | undefined
}

export interface CapturedSheet {
  readonly format: 'png'
  readonly width: number
  readonly height: number
  readonly bytes: Uint8Array<ArrayBuffer>
}

export interface CompareOptions {
  /** The part of the reference to use, as fractions of its size: left, top, width, height. */
  readonly area?: readonly [number, number, number, number] | undefined
  readonly height: number
}

export interface CapturedComparison extends CapturedSheet {
  /** Null when the figure of the reference cannot be told from its background. */
  readonly outline: {readonly overlap: number; readonly bands: ReadonlyArray<OutlineBand>} | null
  /** Why there is no outline. */
  readonly refused?: string
}

export interface DifferenceOptions {
  readonly maps: readonly AreaMap[]
  readonly names: readonly string[]
  readonly labels: readonly [string, string]
}

export interface CapturedDifference extends CapturedSheet {
  readonly changedPercent: number
  readonly areas: ReadonlyArray<AreaChange>
}

export interface CaptureContext2D {
  fillStyle: string | CanvasGradient
  font: string
  textBaseline: CanvasTextBaseline
  fillRect: (x: number, y: number, w: number, h: number) => void
  drawImage: (...args: unknown[]) => void
  getImageData: (x: number, y: number, w: number, h: number) => Pixels
  fillText: (text: string, x: number, y: number) => void
  save: () => void
  restore: () => void
  scale: (x: number, y: number) => void
  createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => CanvasGradient
}

export interface CaptureCanvas2D {
  width: number
  height: number
  getContext: (type: '2d') => CaptureContext2D | null
}

export interface CaptureBackend {
  readonly createCanvas: () => CaptureCanvas2D
  readonly decodeImage: (bytes: Uint8Array) => Promise<CanvasImageSource>
  readonly encode: (canvas: CaptureCanvas2D, mime: string, quality?: number) => Promise<Uint8Array<ArrayBuffer>>
  readonly moodBackground: (moodId: string) => string | undefined
}

export class Capture extends Context.Service<
  Capture,
  {
    readonly still: (options?: StillOptions) => Effect.Effect<CapturedStill, CaptureFailure>
    readonly sheet: (
      tiles: ReadonlyArray<SheetTile>,
      options: SheetOptions,
    ) => Effect.Effect<CapturedSheet, CaptureError>
    readonly compare: (
      reference: Uint8Array,
      render: Uint8Array,
      options: CompareOptions,
    ) => Effect.Effect<CapturedComparison, CaptureError>
    /** Two renders of one view side by side, and the second one again with what changed marked. */
    readonly difference: (
      before: Uint8Array,
      after: Uint8Array,
      options: DifferenceOptions,
    ) => Effect.Effect<CapturedDifference, CaptureError>
  }
>()('exh/engine/Capture') {}

function solidBackdrop(look: {readonly backdrop?: unknown}): string | null {
  return typeof look.backdrop === 'string' && /^#[\da-f]{6}$/i.test(look.backdrop) ? look.backdrop : null
}

function mimeForFormat(format: CaptureFormat): string {
  if (format === 'jpeg') return 'image/jpeg'
  if (format === 'webp') return 'image/webp'
  return 'image/png'
}

function paintBackdrop(
  look: Look,
  g: CaptureContext2D,
  out: CaptureCanvas2D,
  moodBackground: (moodId: string) => string | undefined,
): void {
  const color = solidBackdrop(look)
  if (color) {
    g.fillStyle = color
    g.fillRect(0, 0, out.width, out.height)
    return
  }
  const bg = moodBackground(look.light)
  if (!bg) return
  const match = bg.match(/at (\d+)% (\d+)%/)
  if (!match) return
  const tx = Number(match[1])
  const ty = Number(match[2])
  const cx = tx * 0.01 * out.width
  const cy = ty * 0.01 * out.height
  const rx = Math.SQRT2 * Math.max(cx, out.width - cx)
  const ry = Math.SQRT2 * Math.max(cy, out.height - cy)
  g.save()
  g.scale(1, ry / rx)
  const blend = g.createRadialGradient(cx, (cy * rx) / ry, 0, cx, (cy * rx) / ry, rx)
  for (const [, hex, f] of bg.matchAll(/(#[\da-f]+)(?: (\d+)%)?/gi)) {
    if (hex) blend.addColorStop(f ? Number(f) * 0.01 : 0, hex)
  }
  g.fillStyle = blend
  g.fillRect(0, 0, out.width, (out.height * rx) / ry)
  g.restore()
}

async function loadDefaultBackend(): Promise<CaptureBackend> {
  const rigLightMod = await import('../studio/rig-light.ts')
  return {
    createCanvas: () => document.createElement('canvas') as CaptureCanvas2D,
    decodeImage: async bytes => {
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]))
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        return image
      } finally {
        URL.revokeObjectURL(url)
      }
    },
    encode: async (canvas, mime, quality) => {
      const element = canvas as HTMLCanvasElement
      // Not `toBlob`: it rounds the colours of half-transparent pixels, such as hair, differently.
      const response = await fetch(element.toDataURL(mime, quality))
      return new Uint8Array(await response.arrayBuffer())
    },
    moodBackground: moodId => rigLightMod.moods[moodId as LightMoodId]?.bg,
  }
}

const make = (providedBackend?: CaptureBackend) =>
  Effect.gen(function* () {
    const stage = yield* Stage.Stage
    const groom = yield* Groom.Groom
    const doc = yield* Document.Document
    const wardrobe = yield* Wardrobe.Wardrobe
    const motion = yield* Motion.Motion
    const session = yield* EngineSession.EngineSession

    let backend: CaptureBackend | undefined = providedBackend

    const ensureBackend = Effect.fn('Capture.ensureBackend')(function* () {
      if (backend) return backend
      const loaded = yield* Effect.tryPromise({
        try: loadDefaultBackend,
        catch: cause => new CaptureError({reason: 'renderFailed', cause}),
      })
      backend = loaded
      return loaded
    })

    const still = Effect.fn('Capture.still')(function* (options: StillOptions = {}) {
      const view = options.view === undefined ? 'front' : options.view
      const crop = options.crop ?? 'full'
      const width = options.width ?? 1024
      const height = options.height ?? 1024
      const transparent = options.transparent ?? false
      const background = options.background
      const format = options.format ?? 'png'
      const quality = options.quality ?? 0.85
      const shouldSettle = options.settle ?? true

      if (
        !Number.isFinite(width) ||
        width < 1 ||
        !Number.isFinite(height) ||
        height < 1 ||
        !Number.isFinite(quality) ||
        quality <= 0 ||
        quality > 1
      ) {
        return yield* Effect.fail(new CaptureError({reason: 'invalidInput', cause: undefined}))
      }

      // Explicit readiness via Effect Latches and surface/groom promises (zero sleeps or polling).
      if (!options.live) yield* session.finishLive
      const live = session.isLiveSync()
      yield* session.idle
      yield* wardrobe.idle
      yield* motion.idle
      yield* stage.surfaceReady
      if (shouldSettle) {
        yield* groom.settle()
      }

      const rawStage = stage.rawSync()
      if (!rawStage) {
        return yield* Effect.fail(new CaptureError({reason: 'notMounted', cause: undefined}))
      }
      const state = yield* doc.current
      const resolved = yield* ensureBackend()

      stage.camera.stop()
      motion.pauseSync()
      if (options.camera) {
        stage.camera.restore({
          position: options.camera.position,
          target: options.camera.target,
          ...(options.camera.up !== undefined ? {up: options.camera.up} : {}),
        })
      } else {
        stage.camera.focus(crop, {animated: false})
        if (view) {
          stage.camera.orient(view, false)
        }
      }

      // Let the camera / viewport resize settle for one EngineClock animation frame.
      if (!live) yield* stage.waitForFrame

      if (!live) rawStage.settleFloor?.()
      const floors = stage.floorsSync()
      const shown = floors.map(floor => floor.visible)
      const clear = transparent || Boolean(background)
      const res = live ? Math.min(LIVE_EDGE, Math.max(width, height)) : Math.max(width, height)

      const capturedCanvas = yield* motion.holdEyesStill(
        Effect.try({
          try: () => {
            try {
              if (transparent) {
                for (const floor of floors) floor.visible = false
              }
              const {renderer} = rawStage
              const drawCurrent = (): CaptureCanvas2D => {
                rawStage.render({studioOnly: true})
                const image = renderer.domElement
                const w = image.width
                const h = image.height
                const out = resolved.createCanvas()
                out.width = Math.round(w)
                out.height = Math.round(h)
                const g = out.getContext('2d')
                if (!g) throw new CaptureError({reason: 'contextUnavailable', cause: undefined})
                if (!clear) {
                  paintBackdrop(state.look, g, out, resolved.moodBackground)
                }
                g.drawImage(image, 0, 0, out.width, out.height)
                return out
              }

              if (!res) {
                return drawCurrent()
              }

              const before = renderer.getSize(new Vector2())
              const ratio = renderer.getPixelRatio()
              const aspect = rawStage.cropGate || before.x / before.y
              const w = res || renderer.domElement.width
              const h = res || renderer.domElement.height
              const targetWidth = Math.max(1, Math.round(Math.min(w, h * aspect)))
              const targetHeight = Math.max(1, Math.round(Math.min(h, w / aspect)))
              try {
                renderer.setDrawingBufferSize(targetWidth, targetHeight, 1)
                return drawCurrent()
              } finally {
                renderer.setDrawingBufferSize(before.x, before.y, ratio)
              }
            } finally {
              floors.forEach((floor, index) => {
                floor.visible = shown[index] ?? true
              })
              // Only a drag step skips this: another frame follows it.
              if (!live) rawStage.render()
            }
          },
          catch: cause => (cause instanceof CaptureError ? cause : new CaptureError({reason: 'renderFailed', cause})),
        }),
      )

      let finalCanvas = capturedCanvas
      if (background) {
        finalCanvas = yield* Effect.try({
          try: () => {
            const out = resolved.createCanvas()
            out.width = capturedCanvas.width
            out.height = capturedCanvas.height
            const g = out.getContext('2d')
            if (!g) throw new CaptureError({reason: 'contextUnavailable', cause: undefined})
            g.fillStyle = background
            g.fillRect(0, 0, out.width, out.height)
            g.drawImage(capturedCanvas, 0, 0)
            return out
          },
          catch: cause => (cause instanceof CaptureError ? cause : new CaptureError({reason: 'renderFailed', cause})),
        })
      }

      if (options.rulers) {
        const {width: w, height: h} = finalCanvas
        const scene = rulerScene(rawStage, w, h)
        const g = finalCanvas.getContext('2d')
        if (scene && g) paintMarks(g, rulerMarks(scene))
      }

      const savedCamera = stage.camera.save() ?? {
        position: [0, 0, 0],
        target: [0, 0, 0],
        crop,
        side: stage.sideSync(),
      }
      const stillSettling = live || groom.isSettlingSync()

      const bytes = yield* Effect.tryPromise({
        try: () => resolved.encode(finalCanvas, mimeForFormat(format), quality),
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })

      return {
        format,
        width: finalCanvas.width,
        height: finalCanvas.height,
        bytes,
        camera: savedCamera,
        settling: stillSettling,
      } satisfies CapturedStill
    })

    const sheet = Effect.fn('Capture.sheet')(function* (tiles: ReadonlyArray<SheetTile>, options: SheetOptions) {
      const {columns, tileWidth, tileHeight, background = '#1c1a18', label = true} = options
      if (
        tiles.length === 0 ||
        !Number.isInteger(columns) ||
        columns < 1 ||
        !Number.isFinite(tileWidth) ||
        tileWidth < 1 ||
        !Number.isFinite(tileHeight) ||
        tileHeight < 1
      ) {
        return yield* Effect.fail(new CaptureError({reason: 'invalidInput', cause: undefined}))
      }

      const resolved = yield* ensureBackend()
      const rows = Math.ceil(tiles.length / columns)
      const bar = label ? Math.round(tileHeight * 0.07) : 0
      const out = resolved.createCanvas()
      out.width = columns * tileWidth
      out.height = rows * (tileHeight + bar)
      const g = out.getContext('2d')
      if (!g) {
        return yield* Effect.fail(new CaptureError({reason: 'contextUnavailable', cause: undefined}))
      }
      g.fillStyle = background
      g.fillRect(0, 0, out.width, out.height)

      for (const [index, tile] of tiles.entries()) {
        const image = yield* Effect.tryPromise({
          try: () => resolved.decodeImage(tile.bytes),
          catch: cause => new CaptureError({reason: 'decodeFailed', cause}),
        })
        const x = (index % columns) * tileWidth
        const y = Math.floor(index / columns) * (tileHeight + bar)
        g.drawImage(image, x, y + bar, tileWidth, tileHeight)
        if (label) {
          g.fillStyle = '#e8e2da'
          g.font = Math.round(bar * 0.62) + 'px sans-serif'
          g.textBaseline = 'middle'
          g.fillText(tile.label, x + bar * 0.4, y + bar * 0.55)
        }
      }

      const bytes = yield* Effect.tryPromise({
        try: () => resolved.encode(out, 'image/png'),
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })

      return {
        format: 'png',
        width: out.width,
        height: out.height,
        bytes,
      } satisfies CapturedSheet
    })

    const difference = Effect.fn('Capture.difference')(function* (
      before: Uint8Array,
      after: Uint8Array,
      {maps, names, labels}: DifferenceOptions,
    ) {
      const resolved = yield* ensureBackend()
      const [first, second] = yield* Effect.all(
        [before, after].map(bytes =>
          Effect.tryPromise({
            try: () => resolved.decodeImage(bytes) as Promise<CanvasImageSource & {width: number; height: number}>,
            catch: cause => new CaptureError({reason: 'decodeFailed', cause}),
          }),
        ),
      )
      const {width, height} = second!
      const bar = Math.round(height * 0.07)
      const out = resolved.createCanvas()
      out.width = 3 * width
      out.height = height + bar
      const g = out.getContext('2d')
      if (!g) return yield* Effect.fail(new CaptureError({reason: 'contextUnavailable', cause: undefined}))
      g.fillStyle = '#1c1a18'
      g.fillRect(0, 0, out.width, out.height)
      for (const [i, image] of [first!, second!, second!].entries()) g.drawImage(image, i * width, bar, width, height)
      const found = yield* Effect.try({
        try: () =>
          differenceOf(g.getImageData(0, bar, width, height), g.getImageData(width, bar, width, height), maps, names),
        catch: cause => new CaptureError({reason: 'invalidInput', cause}),
      })
      // The figure steps back, so that the marked change stands out whatever its colors are.
      g.fillStyle = 'rgba(22,24,28,0.62)'
      g.fillRect(2 * width, bar, width, height)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const strength = found.change[y * width + x]!
          if (!strength) continue
          let end = x + 1
          while (end < width && found.change[y * width + end]! >> 5 === strength >> 5) end++
          g.fillStyle = `rgba(255,${190 - (strength >> 5) * 18},40,${(0.35 + (0.6 * strength) / 255).toFixed(2)})`
          g.fillRect(2 * width + x, bar + y, end - x, 1)
          x = end - 1
        }
      g.fillStyle = '#e8e2da'
      g.font = `${Math.round(bar * 0.5)}px sans-serif`
      g.textBaseline = 'middle'
      for (const [i, text] of [...labels, `changed ${found.changedPercent} %`].entries())
        g.fillText(text, i * width + bar * 0.4, bar * 0.55)
      const bytes = yield* Effect.tryPromise({
        try: () => resolved.encode(out, 'image/png'),
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })
      return {
        format: 'png',
        width: out.width,
        height: out.height,
        bytes,
        changedPercent: found.changedPercent,
        areas: found.areas,
      } satisfies CapturedDifference
    })

    /** The reference, the render and both outlines side by side, with the two figures at the same size. */
    const compare = Effect.fn('Capture.compare')(function* (
      reference: Uint8Array,
      render: Uint8Array,
      {area = [0, 0, 1, 1], height}: CompareOptions,
    ) {
      const resolved = yield* ensureBackend()
      const decode = (bytes: Uint8Array) =>
        Effect.tryPromise({
          try: () => resolved.decodeImage(bytes) as Promise<CanvasImageSource & {width: number; height: number}>,
          catch: cause => new CaptureError({reason: 'decodeFailed', cause}),
        })
      const canvas = (width: number, tall: number) => {
        const out = resolved.createCanvas()
        out.width = Math.max(1, Math.round(width))
        out.height = Math.max(1, Math.round(tall))
        const g = out.getContext('2d')
        return g
          ? Effect.succeed({out, g})
          : Effect.fail(new CaptureError({reason: 'contextUnavailable', cause: undefined}))
      }
      const source = yield* decode(reference)
      const [x, y, w, h] = [
        area[0] * source.width,
        area[1] * source.height,
        area[2] * source.width,
        area[3] * source.height,
      ]
      if (!(w >= 8 && h >= 8 && x >= 0 && y >= 0 && x + w <= source.width + 1 && y + h <= source.height + 1))
        return yield* Effect.fail(new CaptureError({reason: 'invalidInput', cause: undefined}))
      const width = Math.round((height * w) / h)
      const left = yield* canvas(width, height)
      left.g.drawImage(source, x, y, w, h, 0, 0, width, height)
      const still = yield* decode(render)
      const right = yield* canvas((height * still.width) / still.height, height)
      right.g.drawImage(still, 0, 0, right.out.width, height)

      const shown = left.g.getImageData(0, 0, width, height)
      // The outline comes from the whole picture, at a size that is quick to read.
      const size = Math.min(1, 1600 / Math.max(source.width, source.height))
      const whole = yield* canvas(source.width * size, source.height * size)
      whole.g.drawImage(source, 0, 0, whole.out.width, whole.out.height)
      const inWhole = croppedOutline(whole.g.getImageData(0, 0, whole.out.width, whole.out.height), {
        left: x * size,
        top: y * size,
        scale: (h * size) / height,
        width,
        height,
      })
      // Around a plain part of a busy picture there may still be a backdrop to tell the figure from.
      const pictured = 'refused' in inWhole ? picturedOutline(shown) : inWhole
      const [wanted, backdrop] = 'refused' in pictured ? [null, null] : [pictured.outline, pictured.backdrop]
      const drawn = wanted && renderedOutline(right.g.getImageData(0, 0, right.out.width, height))
      const match = wanted && drawn ? {wanted, drawn, ...compareOutlines(wanted, drawn)} : null

      const sheet = yield* canvas(width * (match ? 3 : 2), height)
      sheet.g.fillStyle = backdrop ? `rgb(${backdrop.map(Math.round).join(',')})` : '#8f979b'
      sheet.g.fillRect(0, 0, sheet.out.width, height)
      sheet.g.drawImage(left.out, 0, 0)
      if (!match) {
        const scale = Math.min(1, width / right.out.width)
        sheet.g.drawImage(
          right.out,
          width + (width - right.out.width * scale) / 2,
          0,
          right.out.width * scale,
          height * scale,
        )
      } else {
        const scale = (match.wanted.bottom - match.wanted.top) / (match.drawn.bottom - match.drawn.top)
        const at = axisOf(match.wanted) - axisOf(match.drawn) * scale,
          top = match.wanted.top - match.drawn.top * scale
        const panel = yield* canvas(width, height)
        panel.g.drawImage(right.out, at, top, right.out.width * scale, height * scale)
        sheet.g.drawImage(panel.out, width, 0)
        // Red is only in the reference, blue only in the render, dark in both.
        const fitted = renderedOutline(panel.g.getImageData(0, 0, width, height))
        for (let row = 0; row < height; row++) {
          let start = 0,
            last = -1
          for (let column = 0; column <= width; column++) {
            const i = row * width + column
            const kind = column === width ? -1 : match.wanted.mask[i]! + 2 * (fitted?.mask[i] ?? 0)
            if (kind === last) continue
            if (last > 0) {
              sheet.g.fillStyle = last === 1 ? '#d2453a' : last === 2 ? '#2f6fd0' : '#33383b'
              sheet.g.fillRect(2 * width + start, row, column - start, 1)
            }
            start = column
            last = kind
          }
        }
      }
      const bytes = yield* Effect.tryPromise({
        try: () => resolved.encode(sheet.out, 'image/png'),
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })
      return {
        format: 'png',
        width: sheet.out.width,
        height,
        bytes,
        outline: match && {overlap: match.overlap, bands: match.bands},
        ...('refused' in pictured ? {refused: pictured.refused} : {}),
      } satisfies CapturedComparison
    })

    return Capture.of({still, sheet, compare, difference})
  })

export const layer = Layer.effect(Capture, make())

export const layerWith = (backend: CaptureBackend) => Layer.effect(Capture, make(backend))
