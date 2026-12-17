import {
  InvalidInput,
  type CommandInputDecoded,
  type CommandOutput,
  type FaceAnatomyRow,
  type FaceShapeControl,
  type KnownCommandName,
} from "@exhuman/contracts";
import type { Ctx } from "./document";

type Values = Record<string, number>;

export interface FakeHead {
  values: Values;
  anatomy: { left?: Values; right?: Values };
  expression: Values;
}

export const initialHead = (): FakeHead => ({ values: {}, anatomy: {}, expression: {} });

type Def = Omit<FaceShapeControl, "value">;
type Sided = Omit<FaceAnatomyRow, "left" | "right">;

const camel = (...words: ReadonlyArray<string>) =>
  words
    .join(" ")
    .replace(/[^A-Za-z0-9 ]/g, "")
    .split(" ")
    .filter((word) => word !== "")
    .map((word, index) =>
      index === 0 ? word.toLowerCase() : word[0]?.toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join("");

const SHAPE: Readonly<Record<string, ReadonlyArray<string>>> = {
  Proportions: ["Face width", "Face length", "Forehead", "Skull depth"],
  Brows: ["Brow height", "Brow angle", "Brow ridge"],
  Eyes: ["Eye size", "Eye spacing", "Eye height", "Eye depth", "Eye tilt", "Eye opening"],
  Nose: ["Nose width", "Nose length", "Nose depth", "Nose bridge", "Nose tip"],
  Cheeks: ["Cheek width", "Cheek height", "Cheek fullness"],
  Mouth: ["Mouth width", "Mouth height", "Mouth depth", "Upper lip", "Lower lip", "Corners"],
  "Jaw and chin": ["Jaw width", "Jaw height", "Chin length", "Chin depth", "Chin width"],
  Ears: ["Ear size", "Ear height", "Ear angle"],
};

const ANATOMY: Readonly<Record<string, readonly [ReadonlyArray<string>, ReadonlyArray<string>]>> = {
  Brows: [
    ["Inner brow", "Middle brow", "Outer brow", "Brow hair", "Brow ridge"],
    ["lift", "spread", "depth", "thickness"],
  ],
  Outline: [
    ["Forehead plane", "Temple", "Side plane"],
    ["depth", "curve", "width"],
  ],
  "Upper jaw": [
    ["Upper arch", "Nose base", "Cheek support"],
    ["forward", "width", "tilt", "curve"],
  ],
  "Lower jaw": [
    ["Jawline", "Jaw corner", "Throat", "Under-chin", "Jaw muscle"],
    ["depth", "width", "angle", "definition"],
  ],
  Cheeks: [
    ["Cheekbone", "Front cheek", "Lower cheek"],
    ["height", "width", "volume", "transition into the jaw"],
  ],
  Chin: [
    ["Chin pad", "Chin base"],
    ["fullness", "squareness", "height"],
  ],
  Nose: [
    ["Bridge", "Tip", "Wing", "Nostril"],
    ["width", "height", "curve", "depth"],
  ],
  Lips: [
    ["Upper lip", "Lower lip", "Lip corner", "Lip seam", "Cupid's bow", "Philtrum"],
    ["height", "roll", "volume", "span", "depth"],
  ],
  Eyes: [
    ["Globe", "Upper lid", "Lower lid", "Eye corner"],
    ["height", "depth", "fold", "span"],
  ],
  Skeleton: [
    ["Upper jaw bone", "Lower jaw bone", "Jaw pivot", "Bite plane", "Chin bone"],
    ["forward", "height", "pitch", "width"],
  ],
  Tissue: [
    ["Temple pad", "Cheek pad", "Jowl", "Under-eye pad"],
    ["volume", "lift", "spread"],
  ],
};

const CHANNELS: Readonly<Record<string, ReadonlyArray<string>>> = {
  Brows: ["Raise brows", "Inner brow raise", "Outer brow raise", "Knit brows"],
  "Brow muscles": [
    "Inner lift left",
    "Inner lift right",
    "Outer lift left",
    "Outer lift right",
    "Gather left",
    "Gather right",
    "Lower left",
    "Lower right",
  ],
  Eyes: ["Blink", "Blink left", "Blink right", "Widen", "Squint", "Raise cheeks"],
  Nose: ["Wrinkle nose", "Flare nostrils"],
  Mouth: [
    "Smile",
    "Frown",
    "Purse lips",
    "Round lips",
    "Stretch lips",
    "Show upper teeth",
    "Show lower teeth",
    "Puff cheeks",
  ],
  Jaw: ["Open jaw", "Jaw forward"],
};

const shapeDefs: ReadonlyArray<Def> = Object.entries(SHAPE).flatMap(([group, labels]) =>
  labels.map((label) => ({ key: camel(label), label, group, min: -100, max: 100 })),
);

const anatomyDefs: Readonly<Record<string, ReadonlyArray<Sided>>> = Object.fromEntries(
  Object.entries(ANATOMY).map(([group, [parts, aspects]]) => [
    group,
    parts.flatMap((part) =>
      aspects.map((aspect) => ({
        key: camel(group, part, aspect),
        label: `${part} ${aspect}`,
        min: -100,
        max: 100,
      })),
    ),
  ]),
);

const channelDefs: ReadonlyArray<Def> = [
  ...Object.entries(CHANNELS).flatMap(([group, labels]) =>
    labels.map((label) => ({ key: camel(label), label, group, min: 0, max: 1 })),
  ),
  { key: "lookX", label: "Look left / right", group: "Eyes", min: -1, max: 1 },
  { key: "lookY", label: "Look down / up", group: "Eyes", min: -1, max: 1 },
  { key: "jawShift", label: "Shift jaw", group: "Jaw", min: -1, max: 1 },
].sort((a, b) => Object.keys(CHANNELS).indexOf(a.group) - Object.keys(CHANNELS).indexOf(b.group));

const PRESETS: Readonly<Record<string, { readonly name: string; readonly values: Values }>> = {
  neutral: { name: "Neutral", values: {} },
  smile: { name: "Smile", values: { smile: 0.7, raiseCheeks: 0.2 } },
  laugh: { name: "Laugh", values: { smile: 0.9, openJaw: 0.4, squint: 0.3 } },
  surprise: { name: "Surprise", values: { raiseBrows: 0.8, widen: 0.6, openJaw: 0.3 } },
  frown: { name: "Frown", values: { frown: 0.6, knitBrows: 0.5 } },
  blink: { name: "Blink", values: { blink: 1 } },
};

export const EXPRESSIONS = Object.entries(PRESETS).map(([id, preset]) => ({
  id,
  name: preset.name,
}));

const loose = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

export const findControl = <C extends { readonly key: string; readonly label: string }>(
  controls: ReadonlyArray<C>,
  key: string,
  command: KnownCommandName,
  kind: string,
): C => {
  const wanted = loose(key);
  const match =
    controls.find((control) => control.key === key) ??
    controls.find((control) => loose(control.key) === wanted || loose(control.label) === wanted);
  if (match === undefined) throw new InvalidInput({ reason: `Unknown ${kind} "${key}".`, command });
  return match;
};

const inGroup = (group: string | undefined) => (entry: string) =>
  group === undefined || entry.toLowerCase() === group.toLowerCase();

const faceParams = (
  { state: { head } }: Ctx,
  input: CommandInputDecoded<"face.params">,
): CommandOutput<"face.params"> => {
  const wants = (section: string) => input.section === "all" || input.section === section;
  const wanted = inGroup(input.group);
  return {
    ...(wants("shape")
      ? {
          shape: shapeDefs
            .filter((def) => wanted(def.group))
            .map((def) => ({ ...def, value: head.values[def.key] ?? 0 })),
        }
      : {}),
    ...(wants("anatomy")
      ? {
          anatomy: Object.fromEntries(
            Object.entries(anatomyDefs)
              .filter(([group]) => wanted(group))
              .map(([group, rows]) => [
                group,
                rows.map((row) => ({
                  ...row,
                  left: head.anatomy.left?.[row.key] ?? 0,
                  right: head.anatomy.right?.[row.key] ?? 0,
                })),
              ]),
          ),
        }
      : {}),
    ...(wants("expression")
      ? {
          expression: {
            presets: Object.keys(PRESETS),
            channels: channelDefs
              .filter((def) => wanted(def.group))
              .map((def) => ({ ...def, value: head.expression[def.key] ?? 0 })),
            gaze: { x: head.expression.lookX ?? 0, y: head.expression.lookY ?? 0 },
          },
        }
      : {}),
  };
};

const faceSet = (
  { state: { head } }: Ctx,
  input: CommandInputDecoded<"face.set">,
): CommandOutput<"face.set"> => {
  if (input.anatomy) {
    const rows = Object.values(anatomyDefs).flat();
    const entries = Object.entries(input.values).map(
      ([key, value]) => [findControl(rows, key, "face.set", "anatomy row"), value] as const,
    );
    for (const side of input.side === "both" ? (["left", "right"] as const) : [input.side]) {
      const map = (head.anatomy[side] ??= {});
      for (const [row, value] of entries) {
        if (value === 0) delete map[row.key];
        else map[row.key] = value;
      }
    }
    return { values: { ...head.anatomy } };
  }
  const entries = Object.entries(input.values).map(
    ([key, value]) => [findControl(shapeDefs, key, "face.set", "face control"), value] as const,
  );
  for (const [control, value] of entries) head.values[control.key] = value;
  return { values: Object.fromEntries(entries.map(([control, value]) => [control.key, value])) };
};

const faceExpression = (
  { state: { head } }: Ctx,
  input: CommandInputDecoded<"face.expression">,
): CommandOutput<"face.expression"> => {
  const preset = input.preset === undefined ? undefined : PRESETS[input.preset];
  if (input.preset !== undefined && preset === undefined) {
    throw new InvalidInput({
      reason: `Unknown expression preset "${input.preset}". Valid: ${Object.keys(PRESETS).join(", ")}`,
      command: "face.expression",
    });
  }
  const entries = Object.entries(input.values ?? {}).map(
    ([key, value]) =>
      [findControl(channelDefs, key, "face.expression", "expression channel"), value] as const,
  );
  for (const [control, value] of entries) {
    if (value < control.min || value > control.max) {
      throw new InvalidInput({
        reason: `${control.label} must be within ${control.min}–${control.max}.`,
        command: "face.expression",
      });
    }
  }
  if (preset === undefined && entries.length === 0 && input.gaze === undefined) {
    throw new InvalidInput({
      reason: "Give a preset, channel values or --gaze.",
      command: "face.expression",
    });
  }
  if (preset !== undefined) head.expression = { ...preset.values };
  for (const [control, value] of entries) head.expression[control.key] = value;
  if (input.gaze !== undefined) {
    head.expression.lookX = input.gaze[0];
    head.expression.lookY = input.gaze[1];
  }
  return { expression: { ...head.expression } };
};

export const faceHandlers = {
  "face.params": faceParams,
  "face.set": faceSet,
  "face.expression": faceExpression,
};
