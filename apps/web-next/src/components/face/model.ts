import type { FaceParams, Side } from "@exhuman/contracts";
import { stepForSpan } from "~/components/inspector/numbers";
import { matches } from "~/components/inspector/search";
import {
  currentPick,
  inputOf,
  type HistoryStep,
  type StepRole,
} from "~/components/inspector/steps";
import { asOneStep, call, type Call } from "~/components/inspector/calls";

export type FaceKind = "shape" | "anatomy" | "expression";

export const FACE_KINDS: ReadonlyArray<{ readonly id: FaceKind; readonly label: string }> = [
  { id: "shape", label: "Shape" },
  { id: "anatomy", label: "Anatomy" },
  { id: "expression", label: "Expression" },
];

export interface FaceControl {
  readonly id: string;
  readonly kind: FaceKind;
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly left: number;
  readonly right: number;
}

export interface FaceGroup {
  readonly id: string;
  readonly kind: FaceKind;
  readonly name: string;
  readonly controls: ReadonlyArray<FaceControl>;
}

const whole = (
  kind: "shape" | "expression",
  controls: NonNullable<FaceParams["shape"]>,
): ReadonlyArray<FaceControl> =>
  controls.map(({ value, ...control }) => ({
    ...control,
    id: `${kind}:${control.key}`,
    kind,
    step: stepForSpan(control.min, control.max),
    left: value,
    right: value,
  }));

export const faceControls = (params: FaceParams): ReadonlyArray<FaceControl> => [
  ...whole("shape", params.shape ?? []),
  ...Object.entries(params.anatomy ?? {}).flatMap(([group, rows]) =>
    rows.map((row): FaceControl => ({
      ...row,
      id: `anatomy:${row.key}`,
      kind: "anatomy",
      group,
      step: stepForSpan(row.min, row.max),
    })),
  ),
  ...whole("expression", params.expression?.channels ?? []),
];

export const isSet = (control: FaceControl) => control.left !== 0 || control.right !== 0;

export const sameFaceControl = (a: FaceControl, b: FaceControl) =>
  a.id === b.id &&
  a.left === b.left &&
  a.right === b.right &&
  a.min === b.min &&
  a.max === b.max &&
  a.label === b.label;

export const faceValues = (controls: ReadonlyArray<FaceControl>) =>
  Object.fromEntries(
    controls.map((control) => [
      control.id,
      control.kind === "anatomy" ? `${control.left}|${control.right}` : control.left,
    ]),
  );

export interface FaceView {
  readonly kind: FaceKind;
  readonly group: string | undefined;
  readonly query: string;
  readonly onlySet: boolean;
}

export const groupFace = (controls: ReadonlyArray<FaceControl>): ReadonlyArray<FaceGroup> => {
  const groups = new Map<string, FaceGroup & { readonly controls: Array<FaceControl> }>();
  for (const control of controls) {
    const id = `${control.kind}:${control.group}`;
    const group = groups.get(id);
    if (group === undefined) {
      groups.set(id, { id, kind: control.kind, name: control.group, controls: [control] });
    } else group.controls.push(control);
  }
  return [...groups.values()];
};

export const visibleGroups = (controls: ReadonlyArray<FaceControl>, view: FaceView) =>
  groupFace(
    controls.filter((control) => {
      if (view.onlySet && !isSet(control)) return false;
      if (view.query.trim() !== "") return matches(control, view.query, control.kind);
      return (
        control.kind === view.kind && (view.group === undefined || control.group === view.group)
      );
    }),
  );

export const faceEdit = (control: FaceControl, value: number, side: Side): Call => {
  const values = { [control.key]: value };
  if (control.kind === "expression") return call("face.expression", { values });
  if (control.kind === "shape") return call("face.set", { values });
  return call("face.set", { values, anatomy: true, side });
};

const zeros = (controls: ReadonlyArray<FaceControl>) =>
  Object.fromEntries(controls.map((control) => [control.key, 0]));

const resetCalls = (controls: ReadonlyArray<FaceControl>) => {
  const of = (kind: FaceKind) =>
    controls.filter((control) => control.kind === kind && isSet(control));
  const shape = of("shape");
  const anatomy = of("anatomy");
  const expression = of("expression");
  return [
    ...(shape.length > 0 ? [call("face.set", { values: zeros(shape) })] : []),
    ...(anatomy.length > 0
      ? [call("face.set", { values: zeros(anatomy), anatomy: true, side: "both" })]
      : []),
    ...(expression.length > 0 ? [call("face.expression", { values: zeros(expression) })] : []),
  ];
};

export const resetFace = (controls: ReadonlyArray<FaceControl>) => asOneStep(resetCalls(controls));

const expressionRole = (step: HistoryStep): StepRole => {
  if (step.command !== "face.expression") return { _tag: "Replaced" };
  const { preset, values, gaze } = inputOf(step);
  return typeof preset === "string"
    ? { _tag: "Picked", id: preset, adjusted: values !== undefined || gaze !== undefined }
    : { _tag: "Adjusted" };
};

export const currentExpression = (
  controls: ReadonlyArray<FaceControl>,
  steps: ReadonlyArray<HistoryStep>,
) =>
  controls.some((control) => control.kind === "expression" && isSet(control))
    ? currentPick(steps, "head.expression", expressionRole)
    : { id: "neutral", adjusted: false };
