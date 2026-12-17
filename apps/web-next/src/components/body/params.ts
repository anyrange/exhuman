import { BodyParams, type BodyControl } from "@exhuman/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

export const decodeBodyParams = (output: unknown) =>
  Result.mapError(
    Schema.decodeUnknownResult(BodyParams)(output, { errors: "all" }),
    (error) => error.message,
  );

export interface ControlGroup {
  readonly name: string;
  readonly controls: ReadonlyArray<BodyControl>;
}

export const groupControls = (
  controls: ReadonlyArray<BodyControl>,
): ReadonlyArray<ControlGroup> => {
  const groups = new Map<string, Array<BodyControl>>();
  for (const control of controls) {
    const list = groups.get(control.group);
    if (list === undefined) groups.set(control.group, [control]);
    else list.push(control);
  }
  return [...groups].map(([name, list]) => ({ name, controls: list }));
};

export const stepFor = (control: Pick<BodyControl, "unit" | "min" | "max">) =>
  control.unit === "cm" ? 0.5 : control.max - control.min > 20 ? 0.5 : 0.01;

export const decimalsFor = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

export const formatMeasure = (value: number, step: number) => value.toFixed(decimalsFor(step));
