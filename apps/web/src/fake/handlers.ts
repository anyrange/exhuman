import {API_VERSION, commandDescriptor, ExhRpcs, searchCommands} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import * as Stream from 'effect/Stream'
import {FakeDaemon} from './FakeDaemon'

export const layer = ExhRpcs.toLayer(
  Effect.gen(function* () {
    const daemon = yield* FakeDaemon
    return ExhRpcs.of({
      'Daemon.Health': () => Effect.succeed({ok: true, api: API_VERSION, pid: 4242}),
      'Daemon.Status': () => daemon.status,
      'Command.List': ({search}) =>
        Effect.succeed({
          api: API_VERSION,
          commands: searchCommands(search).map(commandDescriptor),
        }),
      'Command.Invoke': request => daemon.invoke(request),
      'Session.Get': ({session}) => daemon.sessionInfo(session),
      'Session.GetState': ({session}) => daemon.sessionState(session),
      'Events.Subscribe': filter => daemon.events(filter),
      'Viewport.Frame': request => daemon.frame(request),
      'Viewport.Open': request => daemon.openViewport(request),
      'Viewport.Update': request => daemon.updateViewport(request),
      'Files.Read': ({path}) => daemon.readFile(path),
      'Agent.Watch': ({thread}) => daemon.agents.watch(thread),
      'Agent.KeepPicture': ({bytes}) => daemon.agents.keepPicture(bytes),
      'Setup.Status': () => daemon.setupStatus,
      'Setup.Watch': () => Stream.empty,
    })
  }),
)
