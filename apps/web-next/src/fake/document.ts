import {
  EPIC_NOTICE,
  FeatureUnavailable,
  InvalidInput,
  NotFound,
  type CatalogKind,
  type CommandInputDecoded,
  type CommandOutput,
  type DiffEntry,
  type KnownCommandName,
  type StateHash,
} from "@exhuman/contracts";
import * as Predicate from "effect/Predicate";
import { clothingCatalogs, clothingHandlers, initialWardrobe, type FakeWardrobe } from "./clothing";
import { hairCatalogs, hairHandlers, initialHair, type FakeHair } from "./hair";
import { CONTROLS, DETAIL_CONTROLS, controlByKey, keyOf, round, solve } from "./bodyModel";
import { exportCatalog, exportFile } from "./exports";
import { initialPose, poseCatalogs, poseHandlers, type PoseState } from "./pose";
import { initialLighting, sceneCatalogs, sceneHandlers, type LightingState } from "./sceneSection";
import { EXPRESSIONS, faceHandlers, initialHead, type FakeHead } from "./face";
import { initialLook, LOOK_CATALOG, lookHandlers, type FakeLook } from "./look";

export type FakeState = {
  targets: Record<string, number>;
  detail: {
    breasts: { left: Record<string, number>; right: Record<string, number> };
    glutes: { left: Record<string, number>; right: Record<string, number> };
    muscleDefinition: number;
  };
  head: FakeHead;
  look: FakeLook & FakeHair & LightingState;
  wardrobe: FakeWardrobe;
  extra: Record<string, unknown>;
} & PoseState;

export const PRESETS = {
  asian: { name: "Petite", characterName: "Petite 01", targets: { 0: 158, 9: 66 } },
  neutral: { name: "Neutral body", characterName: "Neutral", targets: {} },
} as const;

export type PresetName = keyof typeof PRESETS;

export const initialState = (preset: PresetName): FakeState => ({
  targets: { ...PRESETS[preset].targets },
  detail: {
    breasts: { left: {}, right: {} },
    glutes: { left: {}, right: {} },
    muscleDefinition: 0,
  },
  head: initialHead(),
  look: {
    ...initialLook(),
    ...initialHair(preset),
    ...initialLighting(),
  },
  wardrobe: initialWardrobe(preset),
  ...initialPose(preset),
  extra: {},
});

export const cloneState = (state: FakeState): FakeState => structuredClone(state);

type Tree = Readonly<Record<string, unknown>>;

const isTree = (value: unknown): value is Tree =>
  Predicate.isObject(value) && !Array.isArray(value);

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, entry: unknown) =>
    isTree(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1)))
      : entry,
  ) ?? "undefined";

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

const keysOf = (a: Tree, b: Tree) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

const CHANGED_DEPTH = 3;
const DIFF_DEPTH = 4;
const SHOWN = 80;

/** The paths that differ, to three levels. A key only one side has ends its path. */
const changedPaths = (
  before: unknown,
  after: unknown,
  depth = CHANGED_DEPTH,
  path = "",
): ReadonlyArray<string> => {
  if (same(before, after)) return [];
  if (depth <= 0 || !isTree(before) || !isTree(after)) return [path === "" ? "$" : path];
  return keysOf(before, after).flatMap((key) => {
    const at = path === "" ? key : `${path}.${key}`;
    return key in before && key in after
      ? changedPaths(before[key], after[key], depth - 1, at)
      : [at];
  });
};

const shown = (value: unknown) => {
  const text = JSON.stringify(value);
  if (text === undefined) return null;
  return text.length <= SHOWN
    ? value
    : `<${Array.isArray(value) ? "array" : typeof value} ${text.length} chars>`;
};

const changedValues = (
  before: unknown,
  after: unknown,
  depth = DIFF_DEPTH,
  path = "",
): ReadonlyArray<DiffEntry> => {
  if (same(before, after)) return [];
  if (depth <= 0 || !isTree(before) || !isTree(after))
    return [{ path: path === "" ? "$" : path, from: shown(before), to: shown(after) }];
  return keysOf(before, after).flatMap((key) =>
    changedValues(before[key], after[key], depth - 1, path === "" ? key : `${path}.${key}`),
  );
};

export const diffStates = (before: FakeState, after: FakeState) => ({
  changed: changedPaths(before, after),
  diff: changedValues(before, after),
});

export const hashState = (state: FakeState) => {
  let hash = 0xcbf29ce484222325n;
  for (const char of canonical(state)) {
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

export type Handlers = {
  readonly [N in KnownCommandName]?: (ctx: Ctx, input: CommandInputDecoded<N>) => CommandOutput<N>;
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
            target: state.targets[control.id] ?? control.base,
            fitted: fitted[control.id] ?? control.base,
            unit: control.unit,
            pinned: true,
          },
        ]),
      ),
      height: fitted[0] ?? 0,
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
      return { region: input.region, values: { physics: input.values } };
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
      ({ id: _id, value, pinned, estimated: _estimated, ...control }) => ({
        ...control,
        target: pinned ? value : null,
      }),
    );
    if (input.format === "csv") {
      const csv = [
        "key,label,unit,target,fitted",
        ...controls.map(
          (row) => `${row.key},${row.label},${row.unit},${row.target ?? ""},${row.fitted}`,
        ),
      ].join("\n");
      return {
        csv,
        rows: controls.length,
        ...(input.out !== undefined ? { path: input.out } : {}),
      };
    }
    return { controls, face: [], ...(input.survey ? { survey: [] } : {}) };
  },
  ...faceHandlers,
  ...lookHandlers,
  ...hairHandlers,
  ...clothingHandlers,
  ...poseHandlers,
  ...sceneHandlers,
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
    const catalogs = {
      ...hairCatalogs,
      ...clothingCatalogs,
      ...poseCatalogs,
      ...sceneCatalogs,
      presets: Object.entries(PRESETS).map(([id, { name }]) => ({ id, name })),
      exports: exportCatalog,
      expressions: EXPRESSIONS,
      ...LOOK_CATALOG,
    } satisfies Record<CatalogKind, ReadonlyArray<{ readonly id: string | number }>>;
    return input.kind === undefined
      ? Object.fromEntries(
          Object.entries(catalogs).map(([kind, rows]) => [kind, rows.map((row) => row.id)]),
        )
      : { [input.kind]: catalogs[input.kind] };
  },
  render: ({ session }, input) => ({
    path: input.out ?? `~/.exhuman/renders/${session}/${Date.now()}-${input.view}.png`,
    width: input.width,
    height: input.height,
    view: input.view,
    bytes: input.width * input.height,
    notice: EPIC_NOTICE,
  }),
  export: ({ session }, input) => exportFile(session, input),
};
