import {SessionInfo, SessionNotFound, SessionState, type CommandError, type SessionName} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {stateHash} from '../journal.ts'
import * as DaemonHost from './DaemonHost.ts'
import {attempting, internal} from './errors.ts'
import {decodeWire} from './wire.ts'

export class Sessions extends Context.Service<
  Sessions,
  {
    /** A live or parked session. Asking does not open it. */
    readonly get: (session: SessionName) => Effect.Effect<SessionInfo, SessionNotFound>
    /** The whole editor state. Reopens a parked session, as every command does. */
    readonly state: (session: SessionName) => Effect.Effect<SessionState, CommandError>
  }
>()('exh/rpc/Sessions') {}

const decodeInfo = decodeWire(SessionInfo)
const decodeState = decodeWire(SessionState)

const make = Effect.gen(function* () {
  const manager = yield* DaemonHost.DaemonHost

  const get = Effect.fn('Sessions.get')(function* (session: SessionName) {
    const info = yield* attempting(manager, {command: 'session.info', session}, () => manager.info(session)).pipe(
      Effect.catch(error => (error._tag === 'SessionNotFound' ? Effect.fail(error) : Effect.die(error))),
    )
    return yield* decodeInfo(info).pipe(Effect.orDie)
  })

  const state = Effect.fn('Sessions.state')(function* (session: SessionName) {
    const current = yield* attempting(manager, {command: 'state.get', session}, async () => {
      const live = await manager.session(session)
      return live.enqueue(async () => {
        const value = await live.readState()
        return {state: value, revision: live.journal.revision, stateHash: stateHash(value)}
      })
    })
    return yield* decodeState(current).pipe(Effect.mapError(internal(manager, 'Session.GetState')))
  })

  return Sessions.of({get, state})
})

export const layer = Layer.effect(Sessions, make)
