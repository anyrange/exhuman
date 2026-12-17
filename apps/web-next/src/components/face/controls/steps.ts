import * as Predicate from "effect/Predicate";

export interface HistoryStep {
  readonly command: string;
  readonly input: unknown;
  readonly changed: ReadonlyArray<string>;
}

export interface Pick {
  readonly id: string | number;
  readonly adjusted: boolean;
}

export type StepRole =
  | { readonly _tag: "Picked"; readonly id: string | number; readonly adjusted: boolean }
  | { readonly _tag: "Adjusted" }
  | { readonly _tag: "Unrelated" }
  | { readonly _tag: "Replaced" };

export const inputOf = (step: HistoryStep): Readonly<Record<string, unknown>> =>
  Predicate.isObject(step.input) && !Array.isArray(step.input) ? step.input : {};

const touches = (step: HistoryStep, prefix: string) =>
  step.changed.some(
    (path) => path === "$" || path.startsWith(prefix) || prefix.startsWith(`${path}.`),
  );

// The params commands report values, not which preset produced them. The journal does: the newest
// step that touched those values names the preset, until something other than a tweak replaces it.
export const currentPick = (
  steps: ReadonlyArray<HistoryStep>,
  prefix: string,
  roleOf: (step: HistoryStep) => StepRole,
): Pick | undefined => {
  let adjusted = false;
  for (const step of steps) {
    if (!touches(step, prefix)) continue;
    const role = roleOf(step);
    if (role._tag === "Replaced") return undefined;
    if (role._tag === "Picked") return { id: role.id, adjusted: adjusted || role.adjusted };
    if (role._tag === "Adjusted") adjusted = true;
  }
  return undefined;
};
