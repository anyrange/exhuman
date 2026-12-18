import {AsyncResult, Atom} from 'effect/reactivity'
import * as Option from 'effect/Option'
import type {Values} from '~/components/inspector/touched'
import {commandQueryAtom} from '~/state/commands'
import {lookDefaults} from './model'

// Tone and makeup have no defaults to go back to, so for them "put it back" means the value from
// the first read of the session in this tab. The atom stops following the query once it has one.
export const lookBaselineAtom = Atom.family((session: string) =>
  Atom.keepAlive(
    Atom.make((get): Values | undefined => {
      const known = Option.getOrUndefined(get.self<Values | undefined>())
      if (known !== undefined) return known
      const result = get(commandQueryAtom('look.params', {}, session))
      return AsyncResult.isSuccess(result) ? lookDefaults(result.value.output) : undefined
    }),
  ),
)
