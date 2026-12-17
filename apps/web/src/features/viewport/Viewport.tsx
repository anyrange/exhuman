// The character, drawn by the daemon's own renderer. Drag to orbit, right- or
// shift-drag to pan, scroll to zoom; named views and a contact sheet above.
// Re-renders whenever the session changes, whoever changed it.
import clsx from 'clsx'
import {LayoutGrid, Maximize} from 'lucide-react'
import {useEffect, useRef, useState} from 'react'
import {onEvent} from '../../api/events.ts'
import type {SessionInfo} from '../../api/types.ts'
import {IconButton} from '../../ui/Button.tsx'
import {Choices} from '../../ui/Fields.tsx'
import {toastError} from '../../ui/toast.ts'
import {ContactSheet} from './ContactSheet.tsx'
import {FrameController, type FrameStats} from './frames.ts'
import {Presence} from './Presence.tsx'

const VIEWS = [
  {value: 'front', label: 'Front', key: '1'},
  {value: 'three-quarter', label: '¾', title: 'Three-quarter', key: '2'},
  {value: 'left', label: 'Left', key: '3'},
  {value: 'right', label: 'Right', key: '4'},
  {value: 'back', label: 'Back', key: '5'},
  {value: 'face', label: 'Face', key: '6'},
]

declare global {
  interface Window {
    __exhViewport?: FrameStats
  }
}

const median = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1]! : null)

export function Viewport({session, info}: {session: string; info?: SessionInfo | undefined}) {
  const host = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const controller = useRef<FrameController | null>(null)
  const [view, setView] = useState<string | null>('front')
  const [sheet, setSheet] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [hasFrame, setHasFrame] = useState(false)
  const [stats, setStats] = useState<FrameStats | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const c = new FrameController(session, {
      frame: url => {
        if (img.current) img.current.src = url
        setHasFrame(true)
        setError(null)
        setStats({...c.stats})
        window.__exhViewport = c.stats
      },
      waiting: setWaiting,
      error: e => {
        setError((e as Error).message)
        toastError(e)
      },
    })
    controller.current = c
    const el = host.current!
    const observer = new ResizeObserver(([entry]) => {
      const box = entry!.contentRect
      c.resize(box.width, box.height, Math.min(2, window.devicePixelRatio || 1))
    })
    observer.observe(el)
    const off = onEvent(event => {
      if (event.session !== session) return
      if (
        event.type === 'state.changed' ||
        event.type === 'session.recovered' ||
        (event.type === 'command' && !event.readOnly && event.ok && event.command.startsWith('animation.'))
      )
        c.refresh()
    })
    return () => {
      observer.disconnect()
      off()
      c.dispose()
    }
  }, [session])

  const choose = (v: string) => {
    setView(v)
    controller.current?.setView(v)
  }

  // Pointer gestures.
  const drag = useRef<{x: number; y: number; pan: boolean} | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button > 2) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = {x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey}
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!dx && !dy) return
    d.x = e.clientX
    d.y = e.clientY
    if (d.pan) controller.current?.panBy(dx, dy)
    else controller.current?.orbitBy(dx, dy)
    setView(null)
  }
  const onPointerUp = () => {
    drag.current = null
  }
  useEffect(() => {
    const el = host.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      controller.current?.zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0011)))
      setView(null)
    }
    el.addEventListener('wheel', onWheel, {passive: false})
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const c = controller.current
    if (!c) return
    const step = 24
    const view = VIEWS.find(v => v.key === e.key)
    if (view) {
      choose(view.value)
      return
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const move = moves[e.key]
    if (move) {
      e.preventDefault()
      if (e.shiftKey) c.panBy(move[0], move[1])
      else c.orbitBy(move[0], move[1])
      setView(null)
      return
    }
    if (e.key === '+' || e.key === '=') {
      c.zoomBy(0.85)
      setView(null)
    }
    if (e.key === '-' || e.key === '_') {
      c.zoomBy(1.18)
      setView(null)
    }
  }

  const sizes = controller.current?.sizes
  const parked = info?.status === 'parked'

  return (
    <section className="viewport" aria-label="Character viewport">
      <div className="viewport-bar">
        <Choices
          label="Camera view"
          value={sheet ? null : view}
          onChange={v => {
            setSheet(false)
            choose(v)
          }}
          options={VIEWS.map(v => ({value: v.value, label: v.label, title: `${v.title ?? v.label} view (${v.key})`}))}
        />
        <IconButton label="Contact sheet: five views at once" active={sheet} onClick={() => setSheet(s => !s)}>
          <LayoutGrid size={15} />
        </IconButton>
        <IconButton
          label="Reset camera to front (double-click)"
          onClick={() => {
            setSheet(false)
            choose('front')
          }}
        >
          <Maximize size={15} />
        </IconButton>
      </div>
      <div
        ref={host}
        className={clsx('viewport-stage', sheet && 'is-hidden')}
        tabIndex={0}
        role="application"
        aria-roledescription="3D viewport"
        aria-label="Character render. Drag or arrow keys to orbit, shift to pan, scroll or plus and minus to zoom, 1 to 6 for views."
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={e => e.preventDefault()}
        onDoubleClick={() => choose('front')}
        onKeyDown={onKeyDown}
      >
        <img
          ref={img}
          alt=""
          draggable={false}
          className="viewport-img"
          style={sizes ? {width: sizes.css.width, height: sizes.css.height} : undefined}
        />
        {!hasFrame && !error && (
          <div className="viewport-wait">{parked ? 'Waking the session (a few seconds)…' : 'Rendering…'}</div>
        )}
        {error && !hasFrame && <div className="viewport-wait viewport-error">{error}</div>}
        {waiting && hasFrame && (
          <div className="viewport-spinner" aria-label="Rendering">
            <span className="spinner" />
          </div>
        )}
      </div>
      {sheet && <ContactSheet session={session} />}
      <Presence session={session} />
      {stats && !sheet && (
        <p
          className="viewport-stats"
          title="Preview frame timing: drag frames (half resolution) and the full frame after a gesture settles"
        >
          <span>{stats.size}</span>
          <span>frame {median(stats.full) ?? '–'} ms</span>
          {stats.draft.length > 0 && <span>drag {median(stats.draft)} ms</span>}
          {stats.settle.length > 0 && <span>settle {median(stats.settle)} ms</span>}
        </p>
      )}
    </section>
  )
}
