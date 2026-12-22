// Every service of the daemon. The engine host and the log are the parts a test replaces.
import * as Layer from 'effect/Layer'
import * as Activity from '../services/Activity.ts'
import * as CommandRunner from '../services/CommandRunner.ts'
import * as DaemonLog from '../services/DaemonLog.ts'
import * as EngineHost from '../services/EngineHost.ts'
import * as EventHub from '../services/EventHub.ts'
import * as Files from '../services/Files.ts'
import * as Sessions from '../services/Sessions.ts'
import * as SessionStore from '../services/SessionStore.ts'
import * as Setup from '../services/Setup.ts'
import * as Shutdown from '../services/Shutdown.ts'

/** The services above an engine host and a log. Closing them saves and closes every session. */
export const services = CommandRunner.layer.pipe(
  Layer.provideMerge(Sessions.layer),
  Layer.provideMerge(
    Layer.mergeAll(Activity.layer, EventHub.layer, Files.layer, SessionStore.layer, Setup.layer, Shutdown.layer),
  ),
)

export const layer = (log: (line: string) => void, options: EngineHost.Options = {}) =>
  services.pipe(Layer.provideMerge(EngineHost.layer(options)), Layer.provideMerge(DaemonLog.layer(log)))
