import { useState } from "react";
import type { StateChange } from "~/state/eventLog";

export type Values = Readonly<Record<string, string | number | boolean | null>>;

export interface Touched {
  readonly keys: ReadonlyArray<string>;
  readonly at: (key: string) => number | undefined;
  readonly under: (prefix: string) => number | undefined;
}

export const changedKeys = (before: Values, after: Values): ReadonlyArray<string> =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => before[key] !== after[key],
  );

export const latestUnder = (ticks: Readonly<Record<string, number>>, prefix: string) => {
  const own = Object.entries(ticks).flatMap(([key, tick]) => (key.startsWith(prefix) ? tick : []));
  return own.length === 0 ? undefined : Math.max(...own);
};

export function useTouched(
  values: Values,
  signature: string,
  outside: StateChange | undefined,
): Touched {
  const [memory, setMemory] = useState(() => ({
    values,
    signature,
    mountedSeq: outside?.seq ?? 0,
    tick: 0,
    keys: [] as ReadonlyArray<string>,
    ticks: {} as Readonly<Record<string, number>>,
  }));
  if (signature !== memory.signature) {
    const fresh = outside !== undefined && outside.seq > memory.mountedSeq;
    const keys = fresh ? changedKeys(memory.values, values) : [];
    const tick = memory.tick + 1;
    setMemory({
      values,
      signature,
      mountedSeq: memory.mountedSeq,
      tick,
      keys,
      ticks: fresh
        ? { ...memory.ticks, ...Object.fromEntries(keys.map((key) => [key, tick])) }
        : {},
    });
  }
  return {
    keys: memory.keys,
    at: (key) => memory.ticks[key],
    under: (prefix) => latestUnder(memory.ticks, prefix),
  };
}
