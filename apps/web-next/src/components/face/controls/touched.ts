import { useState } from "react";
import type { StateChange } from "~/state/eventLog";

export type Values = Readonly<Record<string, string | number | boolean>>;

export interface Seen {
  readonly values: Values;
  readonly seq: number;
  readonly touched: Readonly<Record<string, number>>;
}

export const advance = (seen: Seen, values: Values, outside: StateChange | undefined): Seen => {
  if (outside === undefined || outside.seq <= seen.seq) {
    return { values, seq: seen.seq, touched: outside === undefined ? {} : seen.touched };
  }
  const touched: Record<string, number> = { ...seen.touched };
  for (const [id, value] of Object.entries(values)) {
    if (id in seen.values && seen.values[id] !== value) touched[id] = outside.seq;
  }
  return { values, seq: outside.seq, touched };
};

export const touchedBy = (touched: Seen["touched"], change: StateChange | undefined) =>
  Object.keys(touched).filter((id) => touched[id] === change?.seq);

// Compares two confirmed reads instead of the event's paths: those stop at the second or third
// level, which is too shallow to name one control.
export function useTouched(values: Values, outside: StateChange | undefined) {
  const [seen, setSeen] = useState<Seen>(() => ({
    values,
    seq: outside?.seq ?? 0,
    touched: {},
  }));
  if (values === seen.values) return seen.touched;
  const next = advance(seen, values, outside);
  setSeen(next);
  return next.touched;
}
