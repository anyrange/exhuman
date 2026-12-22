import type {CommandInputDecoded, KnownCommandName} from '@exhuman/contracts'
import type {EngineApi} from '../host/page-api.ts'

/** Runs one command in the engine page. The daemon has already validated `input`. */
export type CommandHandler<N extends KnownCommandName> = (h: EngineApi, input: CommandInputDecoded<N>) => unknown

export type CommandHandlers = {readonly [N in KnownCommandName]?: CommandHandler<N>}
