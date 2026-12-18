import {SetupStatus, type SetupProgress} from '@exhuman/contracts'
import * as Context from 'effect/Context'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import {checkSetup} from '../setup.ts'
import {decodeWire} from './wire.ts'

/**
 * Reports on the character assets. It cannot install them: that needs the publisher's terms, which
 * only the person at the terminal can accept, with `exh setup`.
 */
export class Setup extends Context.Service<
  Setup,
  {
    readonly status: Effect.Effect<SetupStatus>
    /**
     * Which groups are installed, now and each time that changes, until all are. `exh setup` is a
     * separate process that shares only its files, so bytes and steps in between are not known here.
     */
    readonly watch: Stream.Stream<SetupProgress>
  }
>()('exh/rpc/Setup') {}

const decodeStatus = decodeWire(SetupStatus)

const progressOf = (status: SetupStatus): SetupProgress => {
  const ready = status.groups.filter(group => group.ready).length
  return {
    phase: status.ready ? 'done' : 'idle',
    group: status.groups.find(group => !group.ready)?.id ?? null,
    message: status.ready
      ? 'The character files are installed.'
      : `${ready} of ${status.groups.length} file groups are installed. Run \`exh setup\` in a terminal.`,
    at: new Date().toISOString(),
  }
}

const make = Effect.gen(function* () {
  const check = Effect.fn('Setup.status')(function* () {
    return yield* Effect.promise(checkSetup).pipe(Effect.flatMap(decodeStatus), Effect.orDie)
  })
  // The check looks at every installed file and starts Python once, so calls in a row share it.
  const status = yield* Effect.cachedWithTTL(check(), '5 seconds')

  const watch = Stream.paginate(undefined as string | undefined, last =>
    Effect.gen(function* () {
      if (last !== undefined) yield* Effect.sleep('5 seconds')
      const progress = progressOf(yield* status)
      return [
        progress.message === last ? [] : [progress],
        progress.phase === 'done' ? Option.none() : Option.some(progress.message),
      ] as const
    }),
  )

  return Setup.of({status, watch})
})

export const layer = Layer.effect(Setup, make)
