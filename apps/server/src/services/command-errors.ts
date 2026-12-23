// The errors a command can answer with, and what becomes of everything else.
import {CommandError, EngineFailure, FeatureUnavailable, InternalError, InvalidInput} from '@exhuman/contracts'
import * as Schema from 'effect/Schema'

export const isCommandError = Schema.is(CommandError)

/** `error`, saying which step of a `run` batch it came from (counted from 1). */
export const atStep = (error: CommandError, step: number, command: string): CommandError => {
  const where = `Step ${step} (${command}) failed and the whole batch was rolled back.`
  if (error._tag === 'InternalError') return new InternalError({operation: `step ${step} (${command})`})
  const hint = error.hint === undefined ? where : `${where} ${error.hint}`
  const Same = error.constructor as new (fields: object) => CommandError
  return new Same(Object.assign({}, error, {hint}))
}

/** `error` with the place in a script it came from in front: `character.js:3:1 hair.set: ...`. */
export const atPlace = (error: CommandError, where: string): CommandError => {
  const said = 'hint' in error ? error.hint : undefined
  const rest = said === undefined ? {} : {hint: said}
  const reason = `${where}: ${error.message}`
  switch (error._tag) {
    case 'InvalidInput':
      return new InvalidInput({reason, ...rest, ...(error.issues === undefined ? {} : {issues: error.issues})})
    case 'EngineFailure':
      return new EngineFailure(Object.assign({}, error, {reason: reason.slice(0, 2000)}))
    case 'FeatureUnavailable':
      return new FeatureUnavailable(Object.assign({}, error, {reason}))
    case 'NotFound':
    case 'UnknownCommand':
      return new InvalidInput({reason, ...rest})
    case 'InternalError':
      return new InternalError({operation: where})
    default: {
      // The code says what to do about these; the hint says where it was.
      const Same = error.constructor as new (fields: object) => CommandError
      return new Same(Object.assign({}, error, {hint: `At ${where}. ${said ?? ''}`.trim()}))
    }
  }
}
