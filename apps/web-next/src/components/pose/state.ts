import {
  FOOT_CONTROLS,
  HAND_CONTROLS,
  POSE_JOINTS,
  Vec3,
  type DigitControl,
  type DigitPresetValues,
  type Side,
} from "@exhuman/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { Digits, digitValue, digitValues, sidesOf } from "~/components/digits/digits";
import type { Values } from "~/components/inspector/touched";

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

export const jointLabel = (id: string) => POSE_JOINTS.find((joint) => joint.id === id)?.label ?? id;

const DIGITS = [...HAND_CONTROLS, ...FOOT_CONTROLS];
const DIGIT_KEYS = DIGITS.map((control) => control.key);

const vectors = (area: string, values: Readonly<Record<string, Vec3>>) =>
  Object.entries(values).map(([joint, vector]) => [`${area}.${joint}`, vector.join(" ")] as const);

// Keyed by state path, so `changedNames` reads these and an event's paths alike.
export const poseValues = (state: PoseState): Values => ({
  pose: state.pose,
  amount: state.amount,
  correctives: state.correctives,
  ...Object.fromEntries(vectors("angles", state.angles)),
  ...Object.fromEntries(vectors("translations", state.translations)),
  ...digitValues(state.digits, DIGIT_KEYS),
});

export const changedNames = (changed: ReadonlyArray<string>) => {
  const names = changed.flatMap((path) => {
    const [top = "", second, third] = path.split(".");
    switch (top) {
      case "pose":
        return ["the pose"];
      case "amount":
        return ["Strength"];
      case "correctives":
        return ["Corrective shapes"];
      case "angles":
      case "translations":
        return [second === undefined ? "joints" : jointLabel(second)];
      case "digits": {
        const key = second === "left" || second === "right" ? third : second;
        const control = DIGITS.find((entry) => entry.key === key);
        if (control === undefined) return [];
        return [`${control.group} ${control.label.toLowerCase()}`];
      }
      default:
        return [];
    }
  });
  return names.length === 0 && changed.some((path) => path.startsWith("digits"))
    ? ["hands or feet"]
    : [...new Set(names)];
};
