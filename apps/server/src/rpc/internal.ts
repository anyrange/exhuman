import {InternalError, type CommandError} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {isCommandError} from '../services/command-errors.ts'
import * as DaemonLog from '../services/DaemonLog.ts'

/** Pass a command's own errors on; log any other and answer only with which operation failed. */
export const answering = Effect.fnUntraced(function* (operation: string) {
  const log = yield* DaemonLog.DaemonLog
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, CommandError, R> =>
    Effect.mapError(effect, error => {
      if (isCommandError(error)) return error
      const cause = error instanceof Error && error.cause !== undefined ? ` ${String(error.cause)}` : ''
      log.line(`rpc ${operation}: ${error instanceof Error ? error.message : String(error)}${cause}`)
      return new InternalError({operation})
    })
})
