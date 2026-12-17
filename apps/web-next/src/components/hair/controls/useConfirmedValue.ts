import { useRef, useState } from "react";
import { useLiveEdit } from "~/components/body/useLiveEdit";
import { failureOf, type RunExit } from "~/hooks/useCommand";
import { describeError, errorMessage, type ClientError } from "~/rpc/errors";

export interface Sync {
  readonly revision: number;
  readonly synced: boolean;
}

export type SendValue = (value: number, coalesce: string | undefined) => Promise<RunExit<unknown>>;

export const COALESCE_LIMIT = 64;

export const coalesceKey = (name: string, gesture: string) =>
  `${name.slice(0, COALESCE_LIMIT - gesture.length - 1)}.${gesture}`;

export const failureText = (failure: ClientError) =>
  describeError(failure).issues[0]?.message ?? errorMessage(failure);

export function useConfirmedValue({
  name,
  value,
  sync,
  send,
}: {
  readonly name: string;
  readonly value: number | null;
  readonly sync: Sync;
  readonly send: SendValue;
}) {
  const [local, setLocal] = useState<number | undefined>(undefined);
  const [waitFor, setWaitFor] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const lastRevision = useRef<number | undefined>(undefined);
  const caughtUp = waitFor !== undefined && sync.synced && sync.revision >= waitFor;
  const editing = local !== undefined && !caughtUp;

  const submit = async (next: number, gesture: string | undefined) => {
    const exit = await send(next, gesture === undefined ? undefined : coalesceKey(name, gesture));
    const failure = failureOf(exit);
    if (failure !== undefined) {
      setError(failureText(failure));
      setLocal(undefined);
      return;
    }
    setError(undefined);
    if (exit._tag === "Success") {
      lastRevision.current = exit.value.change?.revision ?? sync.revision;
    }
  };

  const settle = () => setWaitFor(lastRevision.current ?? sync.revision);
  const live = useLiveEdit(submit, settle);

  return {
    shown: editing ? local : value,
    editing,
    error,
    setError,
    change: (next: number) => {
      setWaitFor(undefined);
      setLocal(next);
      setError(undefined);
      live.change(next);
    },
    commit: (next: number) => {
      setLocal(next);
      live.commit(next);
    },
    set: (next: number) => {
      setWaitFor(undefined);
      setLocal(next);
      setError(undefined);
      void submit(next, undefined).then(settle);
    },
  };
}
