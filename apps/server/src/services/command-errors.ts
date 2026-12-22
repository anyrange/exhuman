// The errors a command can answer with, and what becomes of everything else.
import {CommandError, InternalError} from '@exhuman/contracts'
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
