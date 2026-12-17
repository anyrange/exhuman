// Drives the live viewport: turns camera gestures into preview frames from the
// daemon (POST /sessions/:name/frame). Latest-wins end to end — the client
// keeps at most one request in flight plus the newest waiting, and the daemon
// drops this viewer's queued frames when a newer one arrives — so a fast drag
// never builds a backlog of stale frames. Draft frames are half resolution;
// the full frame follows when the gesture settles.
import {frame} from '../../api/http.ts'
import type {Camera} from '../../api/types.ts'
import {LatestWins} from '../../lib/latest.ts'
import {fromCamera, metresPerPixel, pan, rotate, toCamera, zoom, type Orbit} from '../../lib/orbit.ts'
import {frameSizes} from './sizes.ts'

export interface FrameStats {
  /** Request → decoded image, for draft (drag) frames, ms. */
  draft: number[]
  /** Request → decoded image, for full frames, ms. */
  full: number[]
  /** Gesture end → full frame on screen, ms. */
  settle: number[]
  /** Daemon-side render time of the last frame, ms. */
  server: number
  size: string
}

export interface FrameListener {
  frame(url: string, info: {quality: 'draft' | 'full'; camera: Camera; width: number; height: number}): void
  error(error: unknown): void
  waiting(waiting: boolean): void
}

const SETTLE_MS = 140
const keep = (list: number[], value: number) => {
  list.push(Math.round(value))
  if (list.length > 60) list.shift()
}

let viewerSeq = 0

export class FrameController {
  readonly viewer = `ui-${Math.random().toString(36).slice(2, 8)}-${++viewerSeq}`
  view: string | null = 'front'
  orbit: Orbit | null = null
  stats: FrameStats = {draft: [], full: [], settle: [], server: 0, size: ''}
  private scheduler = new LatestWins<void>()
  private css = {width: 0, height: 0}
  private dpr = 1
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private gestureEnd = 0
  private seq = 0
  private shown = 0
  private url: string | null = null
  private session: string
  private listener: FrameListener
  disposed = false

  constructor(session: string, listener: FrameListener) {
    this.session = session
    this.listener = listener
  }

  resize(width: number, height: number, dpr: number) {
    if (width < 16 || height < 16) return
    const changed =
      Math.abs(width - this.css.width) > 0.5 || Math.abs(height - this.css.height) > 0.5 || dpr !== this.dpr
    this.css = {width, height}
    this.dpr = dpr
    if (changed) this.request('full')
  }

  get sizes() {
    return frameSizes(this.css.width, this.css.height, this.dpr)
  }

  setView(view: string) {
    this.view = view
    this.orbit = null
    this.request('full')
  }

  /** Re-render after the character changed: same named view or the same orbit camera. */
  refresh() {
    if (this.settleTimer) return // a gesture is running; its settle frame will show the change
    this.request('full')
  }

  orbitBy(dx: number, dy: number) {
    if (!this.orbit) return
    this.view = null
    this.orbit = rotate(this.orbit, dx, dy)
    this.gesture()
  }

  panBy(dx: number, dy: number) {
    if (!this.orbit) return
    this.view = null
    this.orbit = pan(this.orbit, dx, dy, metresPerPixel(this.orbit, this.css.height))
    this.gesture()
  }

  zoomBy(factor: number) {
    if (!this.orbit) return
    this.view = null
    this.orbit = zoom(this.orbit, factor)
    this.gesture()
  }

  private gesture() {
    this.request('draft')
    if (this.settleTimer) clearTimeout(this.settleTimer)
    this.settleTimer = setTimeout(() => {
      this.settleTimer = null
      this.gestureEnd = performance.now()
      this.request('full')
    }, SETTLE_MS)
  }

  request(quality: 'draft' | 'full') {
    if (this.disposed || !this.css.width) return
    const sizes = this.sizes
    const size = quality === 'draft' ? sizes.draft : sizes.full
    const camera = this.view ? undefined : this.orbit ? toCamera(this.orbit) : undefined
    const view = this.view ?? (camera ? undefined : 'front')
    const seq = ++this.seq
    const waitTimer = setTimeout(() => this.listener.waiting(true), 450)
    this.scheduler
      .run(async () => {
        const t0 = performance.now()
        const result = await frame(this.session, {
          view,
          camera,
          width: size.width,
          height: size.height,
          viewer: this.viewer,
          format: 'jpeg',
          quality: quality === 'draft' ? 0.72 : 0.88,
        })
        if (!result || this.disposed || seq < this.shown) return
        const url = URL.createObjectURL(result.blob)
        const img = new Image()
        img.src = url
        await img.decode().catch(() => {})
        if (this.disposed || seq < this.shown) {
          URL.revokeObjectURL(url)
          return
        }
        this.shown = seq
        const ms = performance.now() - t0
        keep(quality === 'draft' ? this.stats.draft : this.stats.full, ms)
        if (quality === 'full' && this.gestureEnd) {
          keep(this.stats.settle, performance.now() - this.gestureEnd)
          this.gestureEnd = 0
        }
        this.stats.server = result.serverMs
        this.stats.size = `${size.width}×${size.height}`
        // A named view's camera becomes the orbit to drag from.
        if (this.view || !this.orbit) this.orbit = fromCamera(result.camera)
        const previous = this.url
        this.url = url
        this.listener.frame(url, {quality, camera: result.camera, width: size.width, height: size.height})
        if (previous) setTimeout(() => URL.revokeObjectURL(previous), 1000)
      })
      .then(
        () => {
          clearTimeout(waitTimer)
          this.listener.waiting(false)
        },
        error => {
          clearTimeout(waitTimer)
          this.listener.waiting(false)
          if (!this.disposed) this.listener.error(error)
        },
      )
  }

  dispose() {
    this.disposed = true
    this.scheduler.cancelPending()
    if (this.settleTimer) clearTimeout(this.settleTimer)
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
