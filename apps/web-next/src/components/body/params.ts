import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

export const BodyControl = Schema.Struct({
  key: Schema.String,
  id: Schema.Int,
  label: Schema.String,
  group: Schema.String,
  unit: Schema.String,
  value: Schema.Finite,
  fitted: Schema.Finite,
  withSculpt: Schema.optionalKey(Schema.Finite),
  min: Schema.Finite,
  max: Schema.Finite,
  pinned: Schema.Boolean,
  estimated: Schema.optionalKey(Schema.Boolean),
  readOnly: Schema.optionalKey(Schema.Boolean),
});
export type BodyControl = typeof BodyControl.Type;

export const DetailControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  unit: Schema.String,
  left: Schema.NullOr(Schema.Finite),
  right: Schema.NullOr(Schema.Finite),
});
export type DetailControl = typeof DetailControl.Type;

export const DetailRegion = Schema.Struct({
  side: Schema.String,
  controls: Schema.Array(DetailControl),
});
export type DetailRegion = typeof DetailRegion.Type;

export const MuscleDefinition = Schema.Struct({
  available: Schema.Boolean,
  value: Schema.NullOr(Schema.Finite),
  min: Schema.Finite,
  max: Schema.Finite,
  reason: Schema.optionalKey(Schema.String),
});
export type MuscleDefinition = typeof MuscleDefinition.Type;

export const BodyDetail = Schema.Struct({
  muscleDefinition: Schema.optionalKey(MuscleDefinition),
  breasts: Schema.optionalKey(DetailRegion),
  glutes: Schema.optionalKey(DetailRegion),
});
export type BodyDetail = typeof BodyDetail.Type;

export const BodyParams = Schema.Struct({
  controls: Schema.Array(BodyControl),
  detail: Schema.optionalKey(BodyDetail),
  pinnedCount: Schema.Int,
});
export type BodyParams = typeof BodyParams.Type;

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
