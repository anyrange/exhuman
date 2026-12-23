// What the sections of a character have in common: they read the character, say how it differs from
// what is wanted, and are asked again after those edits until nothing differs any more.
import type * as Effect from 'effect/Effect'
import type {Services} from '../../commands/handler.ts'
import type {SessionError} from '../../services/LiveSession.ts'
import {changeLine} from '../changes.ts'
import type {Issues, Wanted} from './check.ts'

export type Work<A> = Effect.Effect<A, SessionError, Services>

export interface Reader {
  /** The answer of a read-only command, asked once until the next edit. */
  readonly read: <A = any>(command: string, input?: unknown) => Work<A>
  /** The same for answers that never change, such as the catalog. */
  readonly fixed: <A = any>(command: string, input?: unknown) => Work<A>
  readonly issues: Issues
  /** Where relative paths start. */
  readonly cwd?: string | undefined
  readonly note: (text: string) => void
}

export interface Edit {
  readonly command: string
  readonly input: Readonly<Record<string, unknown>>
  /** What it changes, in words. */
  readonly changes: ReadonlyArray<string>
  /** Part of what makes an edit the same as an earlier one that did not last. */
  readonly path: string
  /** Something the answer of the command says that is worth passing on. */
  readonly notes?: ((answer: any) => ReadonlyArray<string>) | undefined
}

export interface Section {
  /** The edits that bring the character closer to `value`; none when it is there. */
  readonly plan: (reader: Reader, value: unknown) => Work<ReadonlyArray<Edit>>
  /** The section as it is now, or undefined when everything is at its default. */
  readonly get: (reader: Reader) => Work<unknown>
}

export const linesOf = (wanted: ReadonlyArray<Wanted>) =>
  wanted.map(({path, field, to}) => changeLine(path, field.now ?? null, to))
