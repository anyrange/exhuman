import type { CommandInput, CommandOutput, KnownCommandName } from "@exhuman/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { createContext, use } from "react";
import { useQuery } from "~/hooks/useCommand";
import { commandQueryAtom } from "~/state/commands";
import { revisionAtom } from "~/state/events";

/** For a place that edits nothing, so nothing waits to be read back. */
export const NEVER = Atom.make(-1);

// The newest revision whose values are on screen, or -1 while the section's read is on its way.
const confirmedFamily = Atom.family((key: string) => {
  const { name, input, session }: { name: KnownCommandName; input: never; session: string } =
    JSON.parse(key);
  return Atom.make((get) =>
    AsyncResult.isWaiting(get(commandQueryAtom(name, input, session)))
      ? -1
      : get(revisionAtom(session)),
  );
});

export const confirmedAtom = <N extends KnownCommandName>(
  name: N,
  input: CommandInput<N>,
  session: string,
) => confirmedFamily(JSON.stringify({ name, input, session }));

export interface SectionScope {
  readonly session: string;
  readonly confirmed: Atom.Atom<number>;
}

export const SectionScopeContext = createContext<SectionScope>({ session: "", confirmed: NEVER });

export const useSectionScope = () => use(SectionScopeContext);

export const confirmedWhile = (waiting: boolean, scope: SectionScope) =>
  waiting ? scope.confirmed : NEVER;

export interface SectionRead<A> {
  readonly output: A | undefined;
  readonly failure: unknown;
  readonly confirmed: Atom.Atom<number>;
}

export function useSectionRead<N extends KnownCommandName>(
  name: N,
  input: CommandInput<N>,
  session: string,
): SectionRead<CommandOutput<N>> {
  const result = useQuery(name, input, session);
  return {
    output: AsyncResult.isSuccess(result) ? result.value.output : undefined,
    failure: AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined,
    confirmed: confirmedAtom(name, input, session),
  };
}
