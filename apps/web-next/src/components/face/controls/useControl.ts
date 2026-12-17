import { useAtomValue } from "@effect/atom-react";
import type { CommandInput, KnownCommandName } from "@exhuman/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useLayoutEffect, useState } from "react";
import { failureOf, useCommand, type RunExit } from "~/hooks/useCommand";
import { describeError, errorMessage } from "~/rpc/errors";
import { commandQueryAtom } from "~/state/commands";
import { revisionAtom } from "~/state/events";
import { makeLiveValue } from "./liveValue";

export interface Call {
  readonly name: KnownCommandName;
  readonly input: unknown;
}

export const call = <N extends KnownCommandName>(name: N, input: CommandInput<N>): Call => ({
  name,
  input,
});

export const asOneStep = (calls: ReadonlyArray<Call>): Call | undefined => {
  const [first, ...rest] = calls;
  if (first === undefined || rest.length === 0) return first;
  return call("run", {
    commands: calls.map(({ name, input }) => ({
      command: name,
      input: input as Readonly<Record<string, unknown>>,
    })),
  });
};

const problemIn = (exit: RunExit<unknown>): string | undefined => {
  const failure = failureOf(exit);
  if (failure === undefined) return undefined;
  return describeError(failure).issues[0]?.message ?? errorMessage(failure);
};

export function useAction(site: string, session: string) {
  const { invokeUnknown, pending } = useCommand(site);
  const [error, setError] = useState<string | undefined>(undefined);
  const run = async ({ name, input }: Call, coalesce?: string) => {
    const exit = await invokeUnknown(name, input, { session, coalesce, quiet: true });
    const problem = problemIn(exit);
    setError(problem);
    return { ok: problem === undefined, exit };
  };
  return { run, error, setError, pending };
}

export type ParamsCommand = "face.params" | "look.params";

const NEVER = Atom.make(-1);

const confirmedRevisionAtom = {
  "face.params": Atom.family((session: string) => confirmedBy("face.params", session)),
  "look.params": Atom.family((session: string) => confirmedBy("look.params", session)),
};

function confirmedBy(params: ParamsCommand, session: string) {
  return Atom.make((get) =>
    AsyncResult.isWaiting(get(commandQueryAtom(params, {}, session)))
      ? -1
      : get(revisionAtom(session)),
  );
}

interface Local<A> {
  readonly value: A;
  readonly waitFor: number | undefined;
}

// While a person drags, the control follows their hand. After the last edit lands it keeps that
// value only until the params query has re-read that revision, then shows the daemon's value again.
export function useControl<A>({
  site,
  session,
  params,
  value,
  toCall,
}: {
  readonly site: string;
  readonly session: string;
  readonly params: ParamsCommand;
  readonly value: A;
  readonly toCall: (value: A) => Call;
}) {
  const { run, error, setError } = useAction(site, session);
  const [local, setLocal] = useState<Local<A> | undefined>(undefined);
  const waitFor = local?.waitFor;
  const confirmed = useAtomValue(
    waitFor === undefined ? NEVER : confirmedRevisionAtom[params](session),
  );
  const settled = waitFor !== undefined && confirmed >= waitFor;
  if (settled) setLocal(undefined);

  const handlers = {
    send: async (next: A, gesture: string) => {
      const target = toCall(next);
      const { ok, exit } = await run(target, `${target.name}.${gesture}`);
      if (!ok) setLocal(undefined);
      return exit._tag === "Success" ? (exit.value.change?.revision ?? 0) : 0;
    },
    settled: (revision: number) => {
      setLocal((current) =>
        current === undefined ? undefined : { ...current, waitFor: revision },
      );
    },
  };
  const [live] = useState(() => makeLiveValue<A>(handlers));
  useLayoutEffect(() => {
    live.bind(handlers);
  });

  return {
    shown: local === undefined || settled ? value : local.value,
    dragging: local !== undefined && !settled,
    error,
    setError,
    change: (next: A) => {
      setLocal({ value: next, waitFor: undefined });
      live.change(next);
    },
    commit: (next: A) => {
      setLocal({ value: next, waitFor: undefined });
      live.commit(next);
    },
  };
}
