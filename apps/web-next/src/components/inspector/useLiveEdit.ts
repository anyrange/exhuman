import { useAtomValue } from "@effect/atom-react";
import { useLayoutEffect, useState } from "react";
import type { RunExit } from "~/hooks/useCommand";
import { coalesceKey } from "./calls";
import { makeLiveValue } from "./liveValue";
import { problemIn, type Problem } from "./problem";
import { confirmedWhile, useSectionScope } from "./scope";

export type SendValue<A> = (value: A, coalesce: string) => Promise<RunExit<unknown>>;

interface Local<A> {
  readonly value: A;
  readonly waitFor: number | undefined;
}

export const hasLanded = (waitFor: number | undefined, confirmed: number) =>
  waitFor !== undefined && confirmed >= waitFor;

// While a person drags, the control follows their hand. After the last edit lands it keeps that
// value only until the section has read that revision back, then it shows the daemon's value again.
export function useLiveEdit<A>({
  name,
  value,
  send,
}: {
  readonly name: string;
  readonly value: A;
  readonly send: SendValue<A>;
}) {
  const scope = useSectionScope();
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const [local, setLocal] = useState<Local<A> | undefined>(undefined);
  const waitFor = local?.waitFor;
  const confirmed = useAtomValue(confirmedWhile(waitFor !== undefined, scope));
  const landed = hasLanded(waitFor, confirmed);
  if (landed) setLocal(undefined);

  const handlers = {
    send: async (next: A, gesture: string) => {
      const exit = await send(next, coalesceKey(name, gesture));
      const failed = problemIn(exit);
      setProblem(failed);
      if (failed !== undefined) setLocal(undefined);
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

  const hold = (next: A) => {
    setLocal({ value: next, waitFor: undefined });
    setProblem(undefined);
  };
  return {
    shown: local === undefined || landed ? value : local.value,
    editing: local !== undefined && !landed,
    problem,
    setProblem,
    change: (next: A) => {
      hold(next);
      live.change(next);
    },
    commit: (next: A) => {
      hold(next);
      live.commit(next);
    },
  };
}
