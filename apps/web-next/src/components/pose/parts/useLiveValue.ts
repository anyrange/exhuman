import { useRef, useState } from "react";
import { useLiveEdit } from "~/components/body/useLiveEdit";
import { failureOf, type RunExit } from "~/hooks/useCommand";
import { problemOf, type Problem } from "./problem";
import { caughtUp, useSectionSync } from "./sync";

export type SendValue<A> = (value: A, gesture: string | undefined) => Promise<RunExit<unknown>>;

// While a gesture runs, the control follows the pointer. Once the daemon has
// answered and the section has read that revision, the confirmed value shows.
export function useLiveValue<A>(confirmed: A, send: SendValue<A>) {
  const sync = useSectionSync();
  const [local, setLocal] = useState<{ readonly value: A } | undefined>(undefined);
  const [waitFor, setWaitFor] = useState<number | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const lastRevision = useRef<number | undefined>(undefined);

  const push = async (value: A, gesture: string | undefined) => {
    const exit = await send(value, gesture);
    const failure = failureOf(exit);
    if (failure !== undefined) {
      setProblem(problemOf(failure));
      setLocal(undefined);
      return;
    }
    setProblem(undefined);
    if (exit._tag === "Success")
      lastRevision.current = exit.value.change?.revision ?? sync.revision;
  };
  const settled = () => setWaitFor(lastRevision.current ?? sync.revision);
  const live = useLiveEdit<A>(push, settled);

  const hold = (value: A) => {
    setWaitFor(undefined);
    setLocal({ value });
    setProblem(undefined);
  };

  return {
    shown: local !== undefined && !caughtUp(sync, waitFor) ? local.value : confirmed,
    problem,
    setProblem,
    change: (value: A) => {
      hold(value);
      live.change(value);
    },
    commit: (value: A) => {
      hold(value);
      live.commit(value);
    },
    submit: (value: A) => {
      hold(value);
      void push(value, undefined).then(settled);
    },
  };
}
