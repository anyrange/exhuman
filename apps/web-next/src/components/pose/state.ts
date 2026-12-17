import { Vec3, type DigitControl, type DigitPresetValues, type Side } from "@exhuman/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

const DigitValues = Schema.Record(Schema.String, Schema.Finite);

// Shared values sit next to the two per-side records, which override them.
const Digits = Schema.Record(Schema.String, Schema.Union([Schema.Finite, DigitValues]));
export type Digits = typeof Digits.Type;

export const PoseState = Schema.Struct({
  pose: Schema.String,
  amount: Schema.Finite,
  correctives: Schema.Boolean,
  angles: Schema.Record(Schema.String, Vec3),
  translations: Schema.Record(Schema.String, Vec3).annotate({ description: "Metres" }),
  poseOffsets: Schema.optionalKey(Schema.Unknown),
  digits: Digits,
});
export type PoseState = typeof PoseState.Type;

export const POSE_STATE_DEPTH = 3;

export const decodePoseState = (value: unknown) =>
  Result.mapError(
    Schema.decodeUnknownResult(PoseState)(value, { errors: "all" }),
    (error) => error.message,
  );

export const ZERO: Vec3 = [0, 0, 0];

export const digitValue = (digits: Digits, side: "left" | "right", key: string) => {
  const own = digits[side];
  const shared = digits[key];
  const ownValue = typeof own === "object" ? own[key] : undefined;
  return ownValue ?? (typeof shared === "number" ? shared : 0);
};

const sidesOf = (side: Side): ReadonlyArray<"left" | "right"> =>
  side === "both" ? ["left", "right"] : [side];

export const matchesPreset = (
  digits: Digits,
  side: Side,
  controls: ReadonlyArray<DigitControl>,
  preset: DigitPresetValues,
) =>
  sidesOf(side).every((entry) =>
    controls.every(
      ({ key }) => Math.abs(digitValue(digits, entry, key) - (preset[key] ?? 0)) < 0.005,
    ),
  );

export const NEUTRAL = "neutral";

export const activePreset = (
  digits: Digits,
  side: Side,
  controls: ReadonlyArray<DigitControl>,
  presets: Readonly<Record<string, DigitPresetValues>>,
) =>
  matchesPreset(digits, side, controls, {})
    ? NEUTRAL
    : Object.keys(presets).find((id) => matchesPreset(digits, side, controls, presets[id] ?? {}));

export const setCount = (digits: Digits, side: Side, controls: ReadonlyArray<DigitControl>) =>
  controls.filter(({ key }) =>
    sidesOf(side).some((entry) => Math.abs(digitValue(digits, entry, key)) >= 0.005),
  ).length;

export const adjustedJoints = (state: Pick<PoseState, "angles" | "translations">) => [
  ...new Set([...Object.keys(state.angles), ...Object.keys(state.translations)]),
];

export const hasAdjustments = (state: PoseState) =>
  adjustedJoints(state).length > 0 ||
  (state.poseOffsets !== undefined && state.poseOffsets !== null);

export const centimetres = ([x, y, z]: Vec3): Vec3 => [x * 100, y * 100, z * 100];

export const withAxis = (vector: Vec3, axis: 0 | 1 | 2, value: number): Vec3 => [
  axis === 0 ? value : vector[0],
  axis === 1 ? value : vector[1],
  axis === 2 ? value : vector[2],
];

export const sideJoint = (joint: string) =>
  joint.endsWith("_l") ? "left" : joint.endsWith("_r") ? "right" : undefined;
