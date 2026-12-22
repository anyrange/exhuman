import * as Context from 'effect/Context'
import * as Layer from 'effect/Layer'

/** The daemon's log file (`exh daemon.logs`). Causes and page output go here, never into an answer. */
export class DaemonLog extends Context.Service<DaemonLog, {readonly line: (text: string) => void}>()('exh/DaemonLog') {}

export const layer = (line: (text: string) => void) => Layer.succeed(DaemonLog, DaemonLog.of({line}))
