import {
  Frame,
  type CommandError,
  type DaemonEvent,
  type TooManyStreams,
  type FrameRequest,
  type SessionName,
  type ViewerId,
  type ViewportRequest,
} from '@exhuman/contracts'
import type * as Cause from 'effect/Cause'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Predicate from 'effect/Predicate'
import * as Queue from 'effect/Queue'
import * as Schema from 'effect/Schema'
import * as Stream from 'effect/Stream'
import {frameInput} from '../commands/output.ts'
import * as DaemonHost from './DaemonHost.ts'
import * as Events from './Events.ts'
import {attempting, internal} from './errors.ts'
import {jsonValue} from './wire.ts'

export class Viewports extends Context.Service<
  Viewports,
  {
    /** One frame, or null when a newer request from the same viewer replaced it. */
    readonly frame: (request: ViewportRequest) => Effect.Effect<Frame | null, CommandError>
    /**
     * A frame now, and another whenever the character or the request changes. Only an open session
     * is drawn: the stream waits while it is parked, and ends when it closes. It never opens one.
     */
    readonly open: (request: ViewportRequest, connection: number) => Stream.Stream<Frame, CommandError | TooManyStreams>
    /** Change what an open viewer shows. Does nothing when the viewer is not open. */
    readonly update: (request: ViewportRequest) => Effect.Effect<void>
  }
>()('exh/rpc/Viewports') {}

interface Viewer {
  readonly wake: Queue.Queue<void, Cause.Done>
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
  const events = yield* Events.Events
  const viewers = new Map<string, Viewer>()
  const keyOf = (session: SessionName, viewer: ViewerId) => `${session}\n${viewer}`

  const render = (
    session: SessionName,
    ticket: string,
    request: () => FrameRequest,
    {unsettled = Effect.void, reopen = true}: {unsettled?: Effect.Effect<void>; reopen?: boolean} = {},
  ) =>
    attempting(manager, {command: 'frame', session}, () =>
      manager.frame(session, ticket, () => frameInput.parse(request()), {reopen}),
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

  const open = ({session, viewer: viewerId, request: first}: ViewportRequest, connection: number) =>
    Stream.unwrap(
      Effect.gen(function* () {
        yield* events.claim(connection, 'Viewport.Open')
        // A session that does not exist at all is an error; a parked one is drawn once it opens.
        if (!manager.sessions.has(session))
          yield* attempting(manager, {command: 'Viewport.Open', session}, () => manager.info(session))
        const key = keyOf(session, viewerId)
        // One pending wake-up is enough: whoever takes it renders the newest request.
        const viewer: Viewer = {wake: yield* Queue.sliding<void, Cause.Done>(1), request: first, stale: true}
        let shown: {readonly request: FrameRequest; readonly revision: number} | undefined
        const live = () => manager.sessions.get(session)

        const onEvent = (event: DaemonEvent) => {
          if (event.session !== session) return
          if (event.type === 'session.closed') {
            Queue.endUnsafe(viewer.wake)
            return
          }
          if (event.type === 'session.opened' || event.type === 'session.crashed') viewer.stale = true
          else if (event.type === 'command') {
            // Edits announce themselves with `state.changed`. A command that changes the picture but
            // not the state (animation.play) only shows here, with the revision standing still.
            if (event.readOnly !== false || live()?.journal.revision !== shown?.revision) return
            viewer.stale = true
          } else if (event.type !== 'state.changed') return
          Queue.offerUnsafe(viewer.wake, undefined)
        }
        yield* events.watch(onEvent)
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            viewers.set(key, viewer)
            manager.viewers += 1
          }),
          () =>
            Effect.sync(() => {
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
          const current = live()
          // A parked or starting session is drawn once it is open (session.opened wakes the viewer).
          if (current?.status !== 'ready') return Effect.succeed(null)
          if (!viewer.stale && shown?.request === viewer.request && shown.revision === current.journal.revision)
            return Effect.succeed(null)
          let used = viewer.request
          const take = () => {
            viewer.stale = false
            used = viewer.request
            return used
          }
          return render(session, `open ${viewerId}`, take, {unsettled: again, reopen: false}).pipe(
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
