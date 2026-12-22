import {SessionInfo, SessionNotFound, SessionState, type CommandError, type SessionName} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import {stateHash} from '../journal.ts'
import * as Open from '../services/Sessions.ts'
import {decodeWire} from '../wire.ts'
import {answering} from './internal.ts'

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
  const sessions = yield* Open.Sessions
  const answerState = yield* answering('Session.GetState')

  const get = Effect.fn('Sessions.get')(function* (session: SessionName) {
    const info = yield* sessions
      .info(session)
      .pipe(Effect.catch(error => (error._tag === 'SessionNotFound' ? Effect.fail(error) : Effect.die(error))))
    return yield* decodeInfo(info).pipe(Effect.orDie)
  })

  const state = Effect.fn('Sessions.state')((session: SessionName) =>
    Effect.gen(function* () {
      const live = yield* sessions.get(session)
      const value = yield* live.enqueue(
        Effect.map(live.readState, current => ({
          state: current,
          revision: live.journal.revision,
          stateHash: stateHash(current),
        })),
      )
      return yield* decodeState(value)
    }).pipe(answerState),
  )

  return Sessions.of({get, state})
})

export const layer = Layer.effect(Sessions, make)
