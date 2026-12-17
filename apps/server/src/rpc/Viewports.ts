import {
  Frame,
  type CommandError,
  type FrameRequest,
  type SessionName,
  type ViewerId,
  type ViewportRequest,
} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {frameInput} from '../commands/output.ts'
import * as DaemonHost from './DaemonHost.ts'
import {attempting, internal} from './errors.ts'
import {jsonValue} from './wire.ts'

export class Viewports extends Context.Service<
  Viewports,
  {
    /** One frame, or null when a newer request from the same viewer replaced it. */
    readonly frame: (request: ViewportRequest) => Effect.Effect<Frame | null, CommandError>
    /** A frame now, and another whenever the character or the request changes. */
    readonly open: (request: ViewportRequest) => Stream.Stream<Frame, CommandError>
    /** Change what an open viewer shows. Does nothing when the viewer is not open. */
    readonly update: (request: ViewportRequest) => Effect.Effect<void>
  }
>()('exh/rpc/Viewports') {}

interface Viewer {
  readonly wake: Queue.Queue<void>
  request: FrameRequest
  /** Set when the picture changed in a way that neither the request nor the revision shows. */
  stale: boolean
}

/** How long to wait before drawing hair again that had not come to rest. */
const SETTLE_POLL = '500 millis'

// Not decodeWire: its JSON step would turn the bytes into an object.
const decodeFrame = Schema.decodeUnknownEffect(Frame)

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost
  const viewers = new Map<string, Viewer>()
  const keyOf = (session: SessionName, viewer: ViewerId) => `${session}\n${viewer}`

  const render = (
    session: SessionName,
    ticket: string,
    request: () => FrameRequest,
    unsettled: Effect.Effect<void> = Effect.void,
  ) =>
    attempting(manager, {command: 'frame', session}, () =>
      manager.frame(session, ticket, () => frameInput.parse(request())),
    ).pipe(
      Effect.flatMap(image =>
        image === null
          ? Effect.succeed(null)
          : decodeFrame({
              image: {format: image.format, width: image.width, height: image.height, bytes: image.bytes},
              camera: jsonValue(image.camera),
              revision: image.revision,
              renderMs: image.ms,
            }).pipe(
              Effect.mapError(internal(manager, 'Viewport.Frame')),
              Effect.tap(() => (image.settling ? unsettled : Effect.void)),
            ),
      ),
    )

  const frame = Effect.fn('Viewports.frame')(({session, viewer, request}: ViewportRequest) =>
    render(session, viewer, () => request),
  )

  const open = ({session, viewer: viewerId, request: first}: ViewportRequest) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const key = keyOf(session, viewerId)
        // One pending wake-up is enough: whoever takes it renders the newest request.
        const viewer: Viewer = {wake: yield* Queue.sliding<void>(1), request: first, stale: true}
        let shown: {readonly request: FrameRequest; readonly revision: number} | undefined

        const onEvent = (event: unknown) => {
          if (!Predicate.hasProperty(event, 'session') || event.session !== session) return
          if (!Predicate.hasProperty(event, 'type')) return
          if (event.type === 'session.opened' || event.type === 'session.crashed') viewer.stale = true
          else if (event.type === 'command') {
            // Edits announce themselves with `state.changed`. A command that changes the picture but
            // not the state (animation.play) only shows here, with the revision standing still.
            const viewOnly = Predicate.hasProperty(event, 'readOnly') && event.readOnly === false
            if (!viewOnly || manager.sessions.get(session)?.journal.revision !== shown?.revision) return
            viewer.stale = true
          } else if (event.type !== 'state.changed') return
          Queue.offerUnsafe(viewer.wake, undefined)
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            viewers.set(key, viewer)
            manager.viewers += 1
            manager.events.on('event', onEvent)
          }),
          () =>
            Effect.sync(() => {
              manager.events.off('event', onEvent)
              manager.viewers -= 1
              manager.lastActivity = Date.now()
              // A reload can open the same viewer again before the old stream ends.
              if (viewers.get(key) === viewer) viewers.delete(key)
            }),
        )
        yield* Queue.offer(viewer.wake, undefined)

        // Frames do not wait for the hair, so that edits stay fast. Draw it again until it rests.
        const scope = yield* Effect.scope
        let waiting = false
        const again = Effect.suspend(() => {
          if (waiting) return Effect.void
          waiting = true
          return Effect.sync(() => {
            waiting = false
            viewer.stale = true
            Queue.offerUnsafe(viewer.wake, undefined)
          }).pipe(Effect.delay(SETTLE_POLL), Effect.forkIn(scope), Effect.asVoid)
        })

        // Runs once per frame, so it has no span of its own.
        const next = Effect.suspend(() => {
          const live = manager.sessions.get(session)
          if (!viewer.stale && shown?.request === viewer.request && shown.revision === live?.journal.revision)
            return Effect.succeed(null)
          let used = viewer.request
          const take = () => {
            viewer.stale = false
            used = viewer.request
            return used
          }
          return render(session, `open ${viewerId}`, take, again).pipe(
            Effect.tap(result =>
              Effect.sync(() => {
                if (result !== null) shown = {request: used, revision: result.revision}
              }),
            ),
          )
        })
        return Stream.fromQueue(viewer.wake).pipe(
          Stream.mapEffect(() => next),
          Stream.filter(Predicate.isNotNull),
        )
      }),
    )

  const update = Effect.fn('Viewports.update')(({session, viewer, request}: ViewportRequest) =>
    Effect.sync(() => {
      const open_ = viewers.get(keyOf(session, viewer))
      if (open_ === undefined) return
      open_.request = request
      Queue.offerUnsafe(open_.wake, undefined)
    }),
  )

  return Viewports.of({frame, open, update})
})

export const layer = Layer.effect(Viewports, make)
