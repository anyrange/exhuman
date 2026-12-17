import { useState } from "react";
import type { StateChange } from "~/state/eventLog";

export type Values = Readonly<Record<string, string | number | boolean | null>>;

type Marks = Readonly<Record<string, number>>;

export interface Seen {
  readonly values: Values;
  readonly seq: number;
  readonly marks: Marks;
}

export const changedKeys = (before: Values, after: Values): ReadonlyArray<string> =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => before[key] !== after[key],
  );

const NO_MARKS: Marks = {};

export const advance = (seen: Seen, values: Values, outside: StateChange | undefined): Seen => {
  if (outside === undefined) return { values, seq: seen.seq, marks: NO_MARKS };
  if (outside.seq <= seen.seq) return { ...seen, values };
  const marks = { ...seen.marks };
  for (const key of changedKeys(seen.values, values)) marks[key] = outside.seq;
  return { values, seq: outside.seq, marks };
};

export interface Touched {
  readonly latest: ReadonlyArray<string>;
  readonly any: ReadonlyArray<string>;
  readonly at: (...keys: ReadonlyArray<string>) => number | undefined;
  readonly under: (...prefixes: ReadonlyArray<string>) => number | undefined;
}

const newest = (marks: ReadonlyArray<number | undefined>) =>
  marks.reduce<number | undefined>(
    (top, mark) => (mark === undefined || (top !== undefined && top > mark) ? top : mark),
    undefined,
  );

export const touchedFrom = (marks: Marks, outside: StateChange | undefined): Touched => ({
  latest: Object.keys(marks).filter((key) => marks[key] === outside?.seq),
  any: Object.keys(marks),
  at: (...keys) => newest(keys.map((key) => marks[key])),
  under: (...prefixes) =>
    newest(
      Object.entries(marks).map(([key, mark]) =>
        prefixes.some((prefix) => key.startsWith(prefix)) ? mark : undefined,
      ),
    ),
});

// For a section that reads two commands, each with its own pace.
export const joinTouched = (a: Touched, b: Touched): Touched => ({
  latest: [...a.latest, ...b.latest],
  any: [...a.any, ...b.any],
  at: (...keys) => newest([a.at(...keys), b.at(...keys)]),
  under: (...prefixes) => newest([a.under(...prefixes), b.under(...prefixes)]),
});

// Compares two confirmed reads instead of the event's paths: those stop at the third level, which
// is too shallow to name every control.
export function useTouched(values: Values, outside: StateChange | undefined): Touched {
  const [seen, setSeen] = useState<Seen>(() => ({
    values,
    seq: outside?.seq ?? 0,
    marks: NO_MARKS,
  }));
  if (values === seen.values || changedKeys(seen.values, values).length === 0) {
    return touchedFrom(seen.marks, outside);
  }
  const next = advance(seen, values, outside);
  setSeen(next);
  return touchedFrom(next.marks, outside);
}
