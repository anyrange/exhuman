// The daemon's session manager, as a service. It is still the plain class in daemon/manager.ts;
// this tag is the seam the RPC services depend on until sessions and the engine host are ported.
import * as Context from 'effect/Context'
import * as Layer from 'effect/Layer'
import type {Manager} from '../daemon/manager.ts'

export class DaemonHost extends Context.Service<DaemonHost, Manager>()('exh/rpc/DaemonHost') {}

export const layer = (manager: Manager) => Layer.succeed(DaemonHost, manager)
