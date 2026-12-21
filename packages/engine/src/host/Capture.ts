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
import * as Stage from './Stage.ts'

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
}

export interface CapturedStill {
  readonly format: CaptureFormat
  readonly width: number
  readonly height: number
  readonly base64: string
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly camera: Viewpoint
  readonly settling: boolean
}

export interface SheetTile {
  readonly label: string
  readonly base64?: string | undefined
  readonly bytes?: Uint8Array | undefined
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
  readonly base64: string
  readonly bytes: Uint8Array<ArrayBuffer>
}

export interface CaptureHooks {
  readonly waitLegacyIdle: () => Promise<void>
  readonly pauseMotion: () => void
  readonly holdEyesStill: <T>(fn: () => T | Promise<T>) => Promise<T>
  readonly isReferencesActive?: (() => boolean) | undefined
}

export const noopHooks: CaptureHooks = {
  waitLegacyIdle: async () => {},
  pauseMotion: () => {},
  holdEyesStill: async fn => fn(),
  isReferencesActive: () => false,
}

export interface CaptureContext2D {
  fillStyle: string | CanvasGradient
  font: string
  textBaseline: CanvasTextBaseline
  fillRect: (x: number, y: number, w: number, h: number) => void
  drawImage: (...args: unknown[]) => void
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
  toDataURL: (mime: string, quality?: number) => string
}

export interface CaptureBackend {
  readonly createCanvas: () => CaptureCanvas2D
  readonly decodeImage: (dataUrl: string) => Promise<CanvasImageSource>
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
  }
>()('exh/engine/Capture') {}

export function encodeBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(out)
}

export function decodeBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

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
    createCanvas: () => document.createElement('canvas') as unknown as CaptureCanvas2D,
    decodeImage: async dataUrl => {
      const image = new Image()
      image.src = dataUrl
      await image.decode()
      return image
    },
    moodBackground: moodId => rigLightMod.moods[moodId as LightMoodId]?.bg,
  }
}

const make = (hooks: CaptureHooks = noopHooks, providedBackend?: CaptureBackend) =>
  Effect.gen(function* () {
    const stage = yield* Stage.Stage
    const groom = yield* Groom.Groom
    const doc = yield* Document.Document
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

      // Explicit readiness: session idle Latch, residual M4 flags, surface textures, and deterministic hair settle.
      yield* session.idle
      yield* Effect.tryPromise({
        try: () => hooks.waitLegacyIdle(),
        catch: cause => new CaptureError({reason: 'renderFailed', cause}),
      })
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
      hooks.pauseMotion()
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
      yield* stage.waitForFrame

      const floors = stage.floorsSync()
      const shown = floors.map(floor => floor.visible)
      const clear = transparent || Boolean(background)
      const res = Math.max(width, height)

      const capturedCanvas = yield* Effect.tryPromise({
        try: async () => {
          try {
            if (transparent) {
              for (const floor of floors) floor.visible = false
            }
            const shoot = (): CaptureCanvas2D => {
              const {renderer, cropGate} = rawStage
              const refsActive = Boolean(hooks.isReferencesActive?.())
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

              if (!res && !(cropGate && refsActive)) {
                return drawCurrent()
              }

              const before = renderer.getSize(new Vector2())
              const ratio = renderer.getPixelRatio()
              const aspect = cropGate || before.x / before.y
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
            }

            return await hooks.holdEyesStill(shoot)
          } finally {
            floors.forEach((floor, index) => {
              floor.visible = shown[index] ?? true
            })
            rawStage.render()
          }
        },
        catch: cause => (cause instanceof CaptureError ? cause : new CaptureError({reason: 'renderFailed', cause})),
      })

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

      const encoded = yield* Effect.try({
        try: () => {
          const url = finalCanvas.toDataURL(mimeForFormat(format), quality)
          const comma = url.indexOf(',')
          if (comma < 0) throw Error('Malformed data URL')
          const base64 = url.slice(comma + 1)
          const bytes = decodeBase64(base64)
          return {base64, bytes}
        },
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })

      const savedCamera = stage.camera.save() ?? {
        position: [0, 0, 0],
        target: [0, 0, 0],
        crop,
        side: stage.sideSync(),
      }

      return {
        format,
        width: finalCanvas.width,
        height: finalCanvas.height,
        base64: encoded.base64,
        bytes: encoded.bytes,
        camera: savedCamera,
        settling: groom.isSettlingSync(),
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
        const tileBase64 = tile.base64 ?? (tile.bytes ? encodeBase64(tile.bytes) : undefined)
        if (!tileBase64) {
          return yield* Effect.fail(new CaptureError({reason: 'invalidInput', cause: undefined}))
        }
        const image = yield* Effect.tryPromise({
          try: () => resolved.decodeImage('data:image/png;base64,' + tileBase64),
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

      const encoded = yield* Effect.try({
        try: () => {
          const url = out.toDataURL('image/png')
          const comma = url.indexOf(',')
          if (comma < 0) throw Error('Malformed data URL')
          const base64 = url.slice(comma + 1)
          return {base64, bytes: decodeBase64(base64)}
        },
        catch: cause => new CaptureError({reason: 'encodeFailed', cause}),
      })

      return {
        format: 'png',
        width: out.width,
        height: out.height,
        base64: encoded.base64,
        bytes: encoded.bytes,
      } satisfies CapturedSheet
    })

    return Capture.of({still, sheet})
  })

export const layer = Layer.effect(Capture, make())

export const layerWith = (hooks: CaptureHooks, backend?: CaptureBackend) => Layer.effect(Capture, make(hooks, backend))
