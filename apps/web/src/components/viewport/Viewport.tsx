import {useAtomSet, useAtomValue} from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import {AsyncResult} from 'effect/reactivity'
import {Focus} from 'lucide-react'
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react'
import {Button} from '~/components/ui/button'
import {Kbd} from '~/components/ui/kbd'
import {Spinner} from '~/components/ui/spinner'
import {ToggleGroup, ToggleGroupItem} from '~/components/ui/toggle-group'
import {describeError} from '~/rpc/errors'
import {
  viewportImageAtom,
  VIEWER_ID,
  viewportKey,
  viewportRequestAtom,
  viewportUpdateAtom,
  type FrameRequestInput,
} from '~/state/viewport'
import {cameraFromOrbit, orbitFromCamera, pan, rotate, zoom, type Orbit} from './orbit'

const VIEWS = [
  {name: 'front', label: 'Front'},
  {name: 'three-quarter', label: '¾'},
  {name: 'left', label: 'Side'},
  {name: 'back', label: 'Back'},
  {name: 'face', label: 'Face'},
] as const

const MAX_SCALE = 2
const SETTLE_MS = 160

const pixels = (css: number) => Math.min(2560, Math.max(64, Math.round(css)))

// `full` is as sharp as the screen. `moving` is what the camera gets while it moves: a quarter of
// the pixels on a dense screen, which keeps the picture close to the hand.
const sizesOf = ({width, height}: {readonly width: number; readonly height: number}) => {
  const scale = Math.min(MAX_SCALE, globalThis.devicePixelRatio || 1)
  return {
    full: {width: pixels(width * scale), height: pixels(height * scale)},
    moving: {width: pixels(width), height: pixels(height)},
  }
}

const withoutCamera = (request: FrameRequestInput): FrameRequestInput => {
  const next: {-readonly [K in keyof FrameRequestInput]: FrameRequestInput[K]} = {...request}
  delete next.camera
  delete next.angle
  delete next.crop
  return next
}

function FrameImage({
  viewportKey: key,
  onCamera,
}: {
  readonly viewportKey: string
  readonly onCamera: (orbit: Orbit) => void
}) {
  const result = useAtomValue(viewportImageAtom(key))
  const frame = AsyncResult.isSuccess(result) ? result.value : undefined

  useEffect(() => {
    if (frame !== undefined) onCamera(orbitFromCamera(frame.frame.camera))
  }, [frame, onCamera])

  if (AsyncResult.isFailure(result)) {
    const error = Cause.squash(result.cause)
    const view = error instanceof Error ? describeError(error) : undefined
    return (
      <div className="absolute inset-0 grid place-items-center p-6 text-center text-xs text-stage-foreground">
        <div className="flex max-w-72 flex-col gap-1">
          <span className="font-medium">{view?.title ?? 'Viewport unavailable'}</span>
          <span className="opacity-70">{error instanceof Error ? error.message : String(error)}</span>
        </div>
      </div>
    )
  }
  if (frame === undefined) {
    return (
      <div className="absolute inset-0 grid place-items-center text-stage-foreground">
        <span className="flex items-center gap-2 text-xs">
          <Spinner /> Opening viewport
        </span>
      </div>
    )
  }
  return (
    <>
      <img
        src={frame.url}
        alt={`Character preview at revision ${frame.frame.revision}`}
        draggable={false}
        className="pointer-events-none absolute inset-0 size-full object-contain select-none"
      />
      <div className="pointer-events-none absolute right-2 bottom-2 flex h-6 items-center gap-3 rounded-md bg-background/85 px-2 font-mono text-2xs text-muted-foreground backdrop-blur">
        <span>rev {frame.frame.revision}</span>
        <span>{Math.round(frame.frame.renderMs)} ms</span>
        <span>
          {frame.frame.image.width}×{frame.frame.image.height}
        </span>
      </div>
    </>
  )
}

export function Viewport({session}: {readonly session: string}) {
  const key = viewportKey(session, VIEWER_ID)
  const requestAtom = viewportRequestAtom(key)
  const request = useAtomValue(requestAtom)
  const setRequest = useAtomSet(requestAtom)
  const update = useAtomSet(viewportUpdateAtom)
  const containerRef = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const orbitRef = useRef<Orbit | undefined>(undefined)
  const dragRef = useRef<{readonly x: number; readonly y: number; readonly pan: boolean} | undefined>(undefined)
  const frameRef = useRef<number | undefined>(undefined)
  const sizesRef = useRef<ReturnType<typeof sizesOf> | undefined>(undefined)
  const settleRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestRef = useRef(request)
  useLayoutEffect(() => {
    requestRef.current = request
  }, [request])

  const send = (next: FrameRequestInput) => {
    requestRef.current = next
    setRequest(next)
    update({key, request: next})
  }

  const scheduleOrbit = () => {
    if (frameRef.current !== undefined) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = undefined
      const orbit = orbitRef.current
      if (orbit === undefined) return
      send({...requestRef.current, ...sizesRef.current?.moving, camera: cameraFromOrbit(orbit)})
      clearTimeout(settleRef.current)
      settleRef.current = setTimeout(
        () => actions.current.send({...requestRef.current, ...sizesRef.current?.full}),
        SETTLE_MS,
      )
    })
  }

  const actions = useRef({send, scheduleOrbit})
  useLayoutEffect(() => {
    actions.current = {send, scheduleOrbit}
  })

  useEffect(() => {
    const element = containerRef.current
    if (element === null) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let first = true
    const observer = new ResizeObserver(([entry]) => {
      if (entry === undefined) return
      const before = sizesRef.current?.full
      const sizes = sizesOf(entry.contentRect)
      sizesRef.current = sizes
      if (first) {
        first = false
        const next = {...requestRef.current, ...sizes.full}
        requestRef.current = next
        setRequest(next)
        setReady(true)
        return
      }
      if (before?.width === sizes.full.width && before.height === sizes.full.height) return
      clearTimeout(timer)
      timer = setTimeout(() => actions.current.send({...requestRef.current, ...sizesRef.current?.full}), 140)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [setRequest])

  useEffect(
    () => () => {
      if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current)
      clearTimeout(settleRef.current)
    },
    [],
  )

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      pan: event.shiftKey || event.button === 1,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const orbit = orbitRef.current
    if (drag === undefined || orbit === undefined) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    dragRef.current = {...drag, x: event.clientX, y: event.clientY}
    orbitRef.current = drag.pan ? pan(orbit, dx, dy) : rotate(orbit, dx, dy)
    scheduleOrbit()
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = undefined
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }

  useEffect(() => {
    const element = containerRef.current
    if (element === null) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const orbit = orbitRef.current
      if (orbit === undefined) return
      orbitRef.current = zoom(orbit, event.deltaY)
      actions.current.scheduleOrbit()
    }
    element.addEventListener('wheel', onWheel, {passive: false})
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const onCamera = useCallback((orbit: Orbit) => {
    if (dragRef.current === undefined && frameRef.current === undefined) orbitRef.current = orbit
  }, [])

  const activeView = request.camera === undefined ? (request.view ?? 'front') : undefined

  return (
    <section aria-label="Viewport" className="relative min-h-0 overflow-hidden bg-stage">
      <div
        ref={containerRef}
        data-testid="viewport-surface"
        className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {ready ? <FrameImage viewportKey={key} onCamera={onCamera} /> : null}
      </div>
      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
        <ToggleGroup
          spacing={0}
          size="sm"
          className="rounded-md bg-background/85 shadow-sm backdrop-blur"
          value={activeView === undefined ? [] : [activeView]}
          onValueChange={next => {
            const view = next[0]
            if (view !== undefined) send({...withoutCamera(requestRef.current), view})
          }}
        >
          {VIEWS.map(view => (
            <ToggleGroupItem
              key={view.name}
              value={view.name}
              aria-label={`${view.name} view`}
              className="px-2 text-2xs"
            >
              {view.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {request.camera !== undefined ? (
          <Button
            size="sm"
            variant="secondary"
            className="bg-background/85 backdrop-blur"
            onClick={() =>
              send({
                ...withoutCamera(requestRef.current),
                view: requestRef.current.view ?? 'front',
              })
            }
          >
            <Focus data-icon="inline-start" />
            Reset camera
          </Button>
        ) : null}
      </div>
      <div className="pointer-events-none absolute bottom-2 left-2 flex h-6 items-center gap-2.5 rounded-md bg-background/85 px-1 pr-2 text-2xs text-muted-foreground backdrop-blur">
        <span className="flex items-center gap-1">
          <Kbd>Drag</Kbd> orbit
        </span>
        <span className="flex items-center gap-1">
          <Kbd>⇧ Drag</Kbd> pan
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Scroll</Kbd> zoom
        </span>
      </div>
    </section>
  )
}
