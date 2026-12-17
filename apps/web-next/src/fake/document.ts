import {
  EPIC_NOTICE,
  FeatureUnavailable,
  InvalidInput,
  LIGHT_CONTROLS,
  NotFound,
  type CommandInputDecoded,
  type CommandOutput,
  type DiffEntry,
  type KnownCommandName,
  type StateHash,
} from "@exhuman/contracts";
import * as Predicate from "effect/Predicate";
import { CONTROLS, DETAIL_CONTROLS, controlByKey, keyOf, round, solve } from "./bodyModel";

export interface Garment {
  id: string;
  preset: string;
  name: string;
  type: string;
  visible: boolean;
  color: string | null;
}

export type FakeState = {
  targets: Record<string, number>;
  detail: {
    breasts: { left: Record<string, number>; right: Record<string, number> };
    glutes: { left: Record<string, number>; right: Record<string, number> };
    muscleDefinition: number;
  };
  head: {
    shape: Record<string, number>;
    expression: { preset: string; values: Record<string, number>; gaze: [number, number] };
  };
  look: {
    hairStyle: string;
    hairColor: string;
    rootColor: string | null;
    groom: Record<string, number>;
    skinTone: string;
    skinFinish: string;
    skin: Record<string, number>;
    eyes: Record<string, number | string>;
    light: string;
    lightValues: Record<string, number>;
    floor: boolean;
    backdrop: string | null;
  };
  wardrobe: { shown: boolean; items: Array<Garment> };
  pose: { name: string; amount: number; correctives: boolean };
  animation: { clip: string; time: number; playing: boolean };
  extra: Record<string, unknown>;
};

export const PRESETS = {
  asian: { characterName: "Petite 01", targets: { 0: 158, 9: 66 } },
  neutral: { characterName: "Neutral", targets: {} },
} as const;

export type PresetName = keyof typeof PRESETS;

const GARMENTS = [
  { preset: "sweater", name: "Foldover sweater", type: "top" },
  { preset: "tee", name: "Cotton tee", type: "top" },
  { preset: "track-shorts", name: "Track shorts", type: "bottom" },
  { preset: "wide-trousers", name: "Wide trousers", type: "bottom" },
  { preset: "sneakers", name: "Court sneakers", type: "shoes" },
] as const;

const HAIRSTYLES = [
  "Hair_S_Casual",
  "Hair_M_BobStraight",
  "Hair_L_Waves",
  "Hair_S_Buzz",
  "Hair_M_Ponytail",
];
const POSES = ["asianFitted", "a-pose", "t-pose", "contrapposto", "relaxed"];
const MOODS = ["nocturne", "daylight", "sand", "graphite", "softbox"];
const FACE_CONTROLS = [
  ["noseLength", "Nose length", "Nose"],
  ["noseWidth", "Nose width", "Nose"],
  ["jawWidth", "Jaw width", "Jaw"],
  ["chinLength", "Chin length", "Jaw"],
  ["eyeSize", "Eye size", "Eyes"],
  ["eyeSpacing", "Eye spacing", "Eyes"],
  ["browHeight", "Brow height", "Brows"],
  ["lipFullness", "Lip fullness", "Mouth"],
  ["mouthWidth", "Mouth width", "Mouth"],
  ["cheekbones", "Cheekbones", "Cheeks"],
] as const;

let garmentCounter = 0;
const garmentId = (preset: string) => {
  garmentCounter += 1;
  return `${preset}-${garmentCounter.toString(16).padStart(4, "0")}`;
};

const lightDefaults = () =>
  Object.fromEntries(
    Object.entries(LIGHT_CONTROLS).map(([key, control]) => [key, control.initial]),
  );

export const initialState = (preset: PresetName): FakeState => ({
  targets: { ...PRESETS[preset].targets },
  detail: {
    breasts: { left: {}, right: {} },
    glutes: { left: {}, right: {} },
    muscleDefinition: 0,
  },
  head: { shape: {}, expression: { preset: "neutral", values: {}, gaze: [0, 0] } },
  look: {
    hairStyle: preset === "asian" ? "Hair_M_BobStraight" : "Hair_S_Buzz",
    hairColor: "#3b2a20",
    rootColor: null,
    groom: { length: 0.6, volume: 0.4, curl: 0.1 },
    skinTone: "#c99a7f",
    skinFinish: "natural",
    skin: { melanin: 18, warmth: 0 },
    eyes: { eyeColor: "#5a4632", eyePupil: 30 },
    light: "nocturne",
    lightValues: lightDefaults(),
    floor: true,
    backdrop: null,
  },
  wardrobe: {
    shown: true,
    items:
      preset === "asian"
        ? [
            {
              id: garmentId("tee"),
              preset: "tee",
              name: "Cotton tee",
              type: "top",
              visible: true,
              color: "#b98f6a",
            },
            {
              id: garmentId("track-shorts"),
              preset: "track-shorts",
              name: "Track shorts",
              type: "bottom",
              visible: true,
              color: "#b98f6a",
            },
          ]
        : [],
  },
  pose: { name: "asianFitted", amount: 100, correctives: true },
  animation: { clip: "Idle", time: 0, playing: false },
  extra: {},
});

export const cloneState = (state: FakeState): FakeState => structuredClone(state);

const flatten = (value: unknown, path: string, out: Map<string, unknown>) => {
  if (Predicate.isObject(value) && !Array.isArray(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) out.set(path, "{}");
    for (const [key, entry] of entries) flatten(entry, path === "" ? key : `${path}.${key}`, out);
    return;
  }
  out.set(path, Array.isArray(value) ? JSON.stringify(value) : value);
};

export const diffStates = (before: FakeState, after: FakeState) => {
  const left = new Map<string, unknown>();
  const right = new Map<string, unknown>();
  flatten(before, "", left);
  flatten(after, "", right);
  const diff: Array<DiffEntry> = [];
  for (const path of new Set([...left.keys(), ...right.keys()])) {
    const from = left.get(path);
    const to = right.get(path);
    if (from !== to) diff.push({ path, from: from ?? null, to: to ?? null });
  }
  const changed = [...new Set(diff.map((entry) => entry.path.split(".").slice(0, 2).join(".")))];
  return { changed, diff };
};

export const hashState = (state: FakeState) => {
  let hash = 0xcbf29ce484222325n;
  for (const char of JSON.stringify(state)) {
    hash ^= BigInt(char.charCodeAt(0));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0") as StateHash;
};

export const readPath = (state: FakeState, path: string | undefined): unknown => {
  if (path === undefined || path === "") return state;
  let current: unknown = state;
  for (const segment of path.split(".")) {
    if (!Predicate.isObject(current)) throw new NotFound({ resource: "statePath", id: path });
    current = (current as Record<string, unknown>)[segment];
  }
  if (current === undefined) throw new NotFound({ resource: "statePath", id: path });
  return current;
};

export const prune = (value: unknown, depth: number): unknown => {
  if (!Predicate.isObject(value)) return value;
  if (depth <= 0)
    return Array.isArray(value) ? `<${value.length} items>` : `<${Object.keys(value).length} keys>`;
  if (Array.isArray(value)) return value.map((entry) => prune(entry, depth - 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, prune(entry, depth - 1)]),
  );
};

const writePath = (state: FakeState, path: string, value: unknown, remove: boolean) => {
  const segments = path.split(".");
  const last = segments.pop();
  let current: Record<string, unknown> = state;
  for (const segment of segments) {
    const next = current[segment];
    if (!Predicate.isObject(next)) {
      const created: Record<string, unknown> = {};
      current[segment] = created;
      current = created;
    } else current = next;
  }
  if (last === undefined) return;
  if (remove) delete current[last];
  else current[last] = value;
};

export interface Ctx {
  readonly state: FakeState;
  readonly session: string;
  readonly preset: PresetName;
}

const bodyControl = (key: string) => {
  const control = controlByKey(key);
  if (control === undefined) {
    throw new InvalidInput({
      reason: `Unknown body control "${key}".`,
      command: "body.set",
      hint: "See `exh describe body.params` for the control keys.",
    });
  }
  return control;
};

const bodyControls = (state: FakeState) => {
  const { fitted, bounds, estimatedFat } = solve(state.targets);
  return CONTROLS.map((control) => {
    const pinned = state.targets[control.id] !== undefined;
    const value = state.targets[control.id] ?? fitted[control.id] ?? control.base;
    return {
      key: keyOf(control.label),
      id: control.id,
      label: control.label,
      group: control.group,
      unit: control.unit,
      value: round(value),
      fitted: fitted[control.id] ?? value,
      withSculpt: fitted[control.id] ?? value,
      min: bounds[control.id]?.min ?? control.min,
      max: bounds[control.id]?.max ?? control.max,
      pinned,
      estimated: control.id === 3 && !pinned && Math.abs(estimatedFat - control.base) > 0.01,
      readOnly: control.diagnostic === true,
    };
  });
};

const detailShape = (side: FakeState["detail"]["breasts"]) => ({
  side: "left/right/both",
  controls: DETAIL_CONTROLS.map((control) => ({
    key: control.key,
    label: control.label,
    min: -50,
    max: 50,
    unit: "%",
    left: side.left[control.key] ?? null,
    right: side.right[control.key] ?? null,
  })),
});

type Handlers = {
  readonly [N in KnownCommandName]?: (ctx: Ctx, input: CommandInputDecoded<N>) => CommandOutput<N>;
};

const unknownItem = (command: string, path: string, kind: string, id: string, list: string) =>
  new InvalidInput({
    reason: `No ${kind} "${id}".`,
    command,
    issues: [{ path, message: `Unknown ${kind}` }],
    hint: `See ${list} for the ids.`,
  });

const findGarment = (state: FakeState, ref: string) => {
  const garment = state.wardrobe.items.find(
    (item) =>
      item.id === ref || item.preset === ref || item.name.toLowerCase() === ref.toLowerCase(),
  );
  if (garment === undefined)
    throw unknownItem("clothing", "garment", "garment", ref, "clothing.list");
  return garment;
};

export const handlers: Handlers = {
  "body.params": ({ state }, input) => {
    const controls = bodyControls(state).filter(
      (control) =>
        input.group === undefined || control.group.toLowerCase() === input.group.toLowerCase(),
    );
    return {
      controls,
      pinnedCount: Object.keys(state.targets).length,
      ...(input.detail
        ? {
            detail: {
              muscleDefinition: {
                available: false,
                value: state.detail.muscleDefinition,
                min: 0,
                max: 100,
                reason:
                  "Needs the optional athletic body source, which the fake backend does not provide.",
              },
              breasts: detailShape(state.detail.breasts),
              glutes: detailShape(state.detail.glutes),
            },
          }
        : {}),
    };
  },
  "body.set": ({ state }, input) => {
    const { bounds } = solve(state.targets);
    const entries = Object.entries(input.values).map(
      ([key, value]) => [bodyControl(key), value] as const,
    );
    for (const [control, value] of entries) {
      if (control.diagnostic === true) {
        throw new InvalidInput({
          reason: `${control.label} is a read-only diagnostic.`,
          command: "body.set",
        });
      }
      const range = bounds[control.id] ?? control;
      if (!input.force && (value < range.min - 0.006 || value > range.max + 0.006)) {
        throw new InvalidInput({
          reason: `${control.label} must be within ${range.min}–${range.max}${control.unit === "cm" ? " cm" : ""} for this body.`,
          command: "body.set",
          issues: [
            {
              path: `values.${keyOf(control.label)}`,
              message: `Must be within ${range.min}–${range.max}`,
            },
          ],
          hint: "Pass --force true to override.",
        });
      }
    }
    const before = solve(state.targets).fitted;
    for (const key of input.pin ?? []) {
      const control = bodyControl(key);
      state.targets[control.id] ??= before[control.id] ?? control.base;
    }
    for (const [control, value] of entries) {
      const range = bounds[control.id] ?? control;
      state.targets[control.id] = round(
        input.force ? value : Math.min(range.max, Math.max(range.min, value)),
      );
    }
    const fitted = solve(state.targets).fitted;
    return {
      values: Object.fromEntries(
        entries.map(([control]) => [
          keyOf(control.label),
          {
            target: state.targets[control.id],
            fitted: fitted[control.id],
            unit: control.unit,
            pinned: true,
          },
        ]),
      ),
      height: fitted[0],
    };
  },
  "body.pin": ({ state }, input) => {
    const fitted = solve(state.targets).fitted;
    for (const key of input.keys) {
      const control = bodyControl(key);
      if (control.diagnostic === true) continue;
      if (input.off) delete state.targets[control.id];
      else state.targets[control.id] ??= fitted[control.id] ?? control.base;
    }
    return {
      pinned: CONTROLS.filter((control) => state.targets[control.id] !== undefined).map((control) =>
        keyOf(control.label),
      ),
    };
  },
  "body.unpin-all": ({ state }) => {
    const cleared = Object.keys(state.targets).length;
    state.targets = {};
    return { cleared };
  },
  "body.detail": ({ state }, input) => {
    if (input.region === "muscleDefinition") {
      throw new FeatureUnavailable({
        feature: "muscleDefinition",
        reason: "Needs the optional athletic body source.",
      });
    }
    if (input.region.startsWith("physics-")) {
      state.extra[input.region] = input.values;
      return { region: input.region, values: input.values };
    }
    const region = input.region === "breasts" ? state.detail.breasts : state.detail.glutes;
    for (const [key, value] of Object.entries(input.values)) {
      if (input.side !== "right") region.left[key] = value;
      if (input.side !== "left") region.right[key] = value;
    }
    return { region: input.region, values: region };
  },
  "body.measure": ({ state }, input) => {
    const controls = bodyControls(state).map(
      ({ key, label, group, unit, value, fitted, withSculpt }) => ({
        key,
        label,
        group,
        unit,
        target: value,
        fitted,
        withSculpt,
      }),
    );
    if (input.format === "csv") {
      const csv = [
        "key,label,unit,target,fitted",
        ...controls.map((row) => `${row.key},${row.label},${row.unit},${row.target},${row.fitted}`),
      ].join("\n");
      return {
        csv,
        rows: controls.length,
        ...(input.out !== undefined ? { path: input.out } : {}),
      };
    }
    return { controls, face: [], ...(input.survey ? { survey: [] } : {}) };
  },
  "face.params": ({ state }, input) => ({
    ...(input.section === "shape" || input.section === "all"
      ? {
          shape: FACE_CONTROLS.filter(
            ([, , group]) => input.group === undefined || group === input.group,
          ).map(([key, label, group]) => ({
            key,
            label,
            group,
            min: -100,
            max: 100,
            value: state.head.shape[key] ?? 0,
          })),
        }
      : {}),
    ...(input.section === "expression" || input.section === "all"
      ? { expression: state.head.expression }
      : {}),
  }),
  "face.set": ({ state }, input) => {
    Object.assign(state.head.shape, input.values);
    return { values: input.values };
  },
  "face.expression": ({ state }, input) => {
    state.head.expression = {
      preset: input.preset ?? state.head.expression.preset,
      values: { ...state.head.expression.values, ...input.values },
      gaze: input.gaze !== undefined ? [input.gaze[0], input.gaze[1]] : state.head.expression.gaze,
    };
    return { expression: state.head.expression };
  },
  "look.params": ({ state }) => ({
    skin: { tone: state.look.skinTone, finish: state.look.skinFinish, values: state.look.skin },
    eyes: state.look.eyes,
    makeup: state.extra["makeup.set"] ?? {},
  }),
  "skin.set": ({ state }, input) => {
    if (input.tone !== undefined)
      state.look.skinTone = typeof input.tone === "string" ? input.tone : `tone-${input.tone}`;
    if (input.finish !== undefined) state.look.skinFinish = input.finish;
    Object.assign(state.look.skin, input.values ?? {});
    return {
      skin: { tone: state.look.skinTone, finish: state.look.skinFinish, values: state.look.skin },
    };
  },
  "eyes.set": ({ state }, input) => {
    Object.assign(state.look.eyes, input.values);
    return { eyes: state.look.eyes };
  },
  "hair.params": ({ state }) => ({
    style: { id: state.look.hairStyle },
    color: state.look.hairColor,
    rootColor: state.look.rootColor,
    renderMode: "strands",
    groom: Object.entries(state.look.groom).map(([key, value]) => ({ key, value, min: 0, max: 1 })),
    zones: ["all", "fringe", "sides", "back"],
    brows: state.extra["brows.set"] ?? {},
    lashes: state.extra["lashes.set"] ?? {},
  }),
  "hair.set": ({ state }, input) => {
    if (!HAIRSTYLES.includes(input.style) && input.style !== "none") {
      throw unknownItem("hair.set", "style", "hairstyle", input.style, "catalog.list hairstyles");
    }
    state.look.hairStyle = input.style;
    if (input.color !== undefined) state.look.hairColor = input.color;
    return {
      style: input.style,
      name: input.style.replace(/^Hair_\w_/, ""),
      color: state.look.hairColor,
    };
  },
  "hair.color": ({ state }, input) => {
    state.look.hairColor = input.color;
    if (input.rootColor !== undefined) state.look.rootColor = input.rootColor;
    return { color: input.color };
  },
  "hair.groom": ({ state }, input) => {
    Object.assign(state.look.groom, input.values);
    return { groom: state.look.groom };
  },
  "clothing.list": ({ state }) => ({ shown: state.wardrobe.shown, items: state.wardrobe.items }),
  "clothing.add": ({ state }, input) => {
    const known = GARMENTS.find((garment) => garment.preset === input.garment);
    if (known === undefined) {
      throw unknownItem(
        "clothing.add",
        "garment",
        "garment",
        input.garment,
        "catalog.list garments",
      );
    }
    const item: Garment = {
      id: garmentId(known.preset),
      ...known,
      visible: true,
      color: input.color ?? null,
    };
    const hidden = state.wardrobe.items
      .filter((existing) => existing.type === known.type)
      .map((existing) => existing.id);
    state.wardrobe.items = [
      ...state.wardrobe.items.filter((existing) => existing.type !== known.type),
      item,
    ];
    return { id: item.id, name: item.name, type: item.type, hidden, color: item.color };
  },
  "clothing.remove": ({ state }, input) => {
    const garment = findGarment(state, input.garment);
    state.wardrobe.items = state.wardrobe.items.filter((item) => item.id !== garment.id);
    return { removed: [garment.id], remaining: state.wardrobe.items.length };
  },
  "clothing.dye": ({ state }, input) => {
    const garment = findGarment(state, input.garment);
    garment.color = input.color;
    return { id: garment.id, region: input.region, color: input.color };
  },
  "clothing.visible": ({ state }, input) => {
    findGarment(state, input.garment).visible = input.visible;
    return {
      shown: state.wardrobe.shown,
      items: state.wardrobe.items.map(({ id, name, visible }) => ({ id, name, visible })),
    };
  },
  "pose.set": ({ state }, input) => {
    if (input.pose !== undefined && !POSES.includes(input.pose)) {
      throw unknownItem("pose.set", "pose", "pose", input.pose, "catalog.list poses");
    }
    if (input.pose !== undefined) state.pose.name = input.pose;
    if (input.amount !== undefined) state.pose.amount = input.amount;
    if (input.correctives !== undefined) state.pose.correctives = input.correctives;
    return {
      pose: state.pose.name,
      amount: state.pose.amount,
      correctives: state.pose.correctives,
    };
  },
  "pose.clear": ({ state }) => {
    state.pose = { name: "a-pose", amount: 0, correctives: true };
    return { cleared: true };
  },
  "scene.params": ({ state }) => ({
    mood: state.look.light,
    controls: Object.entries(LIGHT_CONTROLS).map(([key, control]) => ({
      key,
      label: control.label,
      unit: control.unit,
      min: control.min,
      max: control.max,
      value: state.look.lightValues[key] ?? control.initial,
    })),
    floor: state.look.floor,
    backdrop: state.look.backdrop,
  }),
  "scene.light": ({ state }, input) => {
    if (input.mood !== undefined) {
      if (!MOODS.includes(input.mood)) {
        throw new InvalidInput({
          reason: `Unknown light mood "${input.mood}".`,
          command: "scene.light",
          hint: `Use ${MOODS.join(", ")}.`,
        });
      }
      state.look.light = input.mood;
    }
    Object.assign(state.look.lightValues, input.values);
    if (input.floor !== undefined) state.look.floor = input.floor;
    return {
      light: { mood: state.look.light, ...state.look.lightValues, floor: state.look.floor },
    };
  },
  "scene.backdrop": ({ state }, input) => {
    state.look.backdrop = input.color === "none" ? null : input.color;
    return { backdrop: state.look.backdrop };
  },
  "state.get": ({ state }, input) => {
    const value = readPath(state, input.path);
    return {
      path: input.path ?? "",
      value:
        input.keys && Predicate.isObject(value) ? Object.keys(value) : prune(value, input.depth),
      stateHash: hashState(state),
    };
  },
  "state.set": ({ state }, input) => {
    writePath(state, input.path, input.value, input.remove);
    return { path: input.path, value: input.value ?? null };
  },
  "catalog.list": (_ctx, input) => {
    const catalogs: Record<string, ReadonlyArray<unknown>> = {
      hairstyles: HAIRSTYLES.map((id) => ({ id, name: id.replace(/^Hair_\w_/, "") })),
      garments: GARMENTS.map(({ preset, name, type }) => ({ id: preset, name, type })),
      poses: POSES.map((id) => ({ id })),
      lights: MOODS.map((id) => ({ id })),
      presets: Object.keys(PRESETS).map((id) => ({ id })),
      exports: ["glb", "obj", "csv", "project"].map((id) => ({ id })),
    };
    if (input.kind === undefined) {
      return Object.fromEntries(
        Object.entries(catalogs).map(([kind, list]) => [kind, list.length]),
      );
    }
    return { [input.kind]: catalogs[input.kind] ?? [] };
  },
  render: ({ session }, input) => ({
    path: input.out ?? `~/.exhuman/renders/${session}/${Date.now()}-${input.view}.png`,
    width: input.width,
    height: input.height,
    view: input.view,
    bytes: input.width * input.height,
    notice: EPIC_NOTICE,
  }),
  export: ({ session }, input) => {
    if (input.format === "animation") {
      throw new FeatureUnavailable({
        feature: "export animation",
        reason: "No rig has been built for this character.",
        hint: "Build a rig in Pose → Rig first.",
      });
    }
    const extension =
      input.format === "project"
        ? "exhuman"
        : input.format === "csv"
          ? "csv"
          : input.format === "obj"
            ? "obj"
            : input.format === "glb"
              ? "glb"
              : "zip";
    return {
      path: input.out ?? `~/.exhuman/exports/${session}/${session}.${extension}`,
      format: input.format,
      bytes: 4096,
      notices: [EPIC_NOTICE],
    };
  },
};

export const CATALOG = { hairstyles: HAIRSTYLES, garments: GARMENTS, poses: POSES, moods: MOODS };
