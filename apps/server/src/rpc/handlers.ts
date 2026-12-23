// ExhRpcs, one line per RPC: decode (done by Effect RPC), call one service method, return.
import {ExhRpcs} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import * as Agents from '../agents/Agents.ts'
import {keepPicture} from '../agents/pictures.ts'
import * as Commands from './Commands.ts'
import * as Events from './Events.ts'
import * as Files from '../services/Files.ts'
import * as Sessions from './Sessions.ts'
import * as Setup from '../services/Setup.ts'
import * as Status from './Status.ts'
import * as Viewports from './Viewports.ts'

const handlers = ExhRpcs.toLayer(
  Effect.gen(function* () {
    const agents = yield* Agents.Agents
    const commands = yield* Commands.Commands
    const events = yield* Events.Events
    const files = yield* Files.Files
    const sessions = yield* Sessions.Sessions
    const setup = yield* Setup.Setup
    const status = yield* Status.Status
    const viewports = yield* Viewports.Viewports
    return ExhRpcs.of({
      'Daemon.Health': () => status.health,
      'Daemon.Status': () => status.daemon,
      'Command.List': ({search}) => commands.list(search),
      'Command.Invoke': request => commands.invoke(request),
      'Session.Get': ({session}) => sessions.get(session),
      'Session.GetState': ({session}) => sessions.state(session),
      'Events.Subscribe': (filter, {client}) => events.subscribe(filter, client.id),
      'Viewport.Frame': request => viewports.frame(request),
      'Viewport.Open': (request, {client}) => viewports.open(request, client.id),
      'Viewport.Update': request => viewports.update(request),
      'Files.Read': ({path}) => files.read(path),
      'Agent.Watch': ({thread}, {client}) =>
        Stream.unwrap(Effect.as(events.claim(client.id, 'Agent.Watch'), agents.watch(thread))),
      'Agent.KeepPicture': ({bytes}) => Effect.map(keepPicture(bytes), path => ({path})),
      'Setup.Status': () => setup.status,
      'Setup.Watch': () => setup.watch,
    })
  }),
)

/** The handlers with the RPC services they use. The daemon's own services are left to provide. */
export const layer = handlers.pipe(
  Layer.provide([Commands.layer, Sessions.layer, Status.layer, Viewports.layer]),
  Layer.provide(Events.layer),
)
