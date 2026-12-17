import { InvalidInput, LIGHT_CONTROLS, type CommandInputDecoded } from "@exhuman/contracts";

type LightKey = keyof typeof LIGHT_CONTROLS;

export type LightingState = {
  light: string;
  floor?: boolean;
  backdrop?: string;
} & { [K in LightKey]?: number };

const MOODS = ["nocturne", "daylight", "sand", "graphite", "softbox"];

export const initialLighting = (): LightingState => ({ light: "nocturne" });

export const sceneCatalogs = {
  lights: MOODS.map((id) => ({ id })),
  views: [
    { id: "front", name: "Front" },
    { id: "threeQuarter", name: "Three-quarter" },
    { id: "left", name: "Left" },
    { id: "right", name: "Right" },
    { id: "back", name: "Back" },
    { id: "top", name: "Top" },
    { id: "bottom", name: "Bottom" },
  ],
  crops: [
    { id: "full", name: "Full body" },
    { id: "far", name: "Far" },
    { id: "head", name: "Head" },
    { id: "eyes", name: "Eyes" },
    { id: "mouth", name: "Mouth" },
    { id: "torso", name: "Torso" },
    { id: "hips", name: "Hips" },
    { id: "handPair", name: "Both hands" },
    { id: "hands", name: "Hand" },
    { id: "legs", name: "Legs" },
    { id: "feet", name: "Feet" },
  ],
};

const isLightKey = (key: string): key is LightKey => key in LIGHT_CONTROLS;

const invalid = (reason: string) =>
  new InvalidInput({
    reason,
    command: "scene.light",
    hint: "Valid keys and ranges: `exh describe <command>`, `exh catalog.list <kind>`.",
  });

interface SceneCtx {
  readonly state: { readonly look: LightingState };
}

export const sceneHandlers = {
  "scene.params": ({ state: { look } }: SceneCtx) => ({
    mood: look.light,
    controls: Object.entries(LIGHT_CONTROLS).map(([key, control]) => ({
      key,
      label: control.label,
      unit: control.unit,
      min: control.min,
      max: control.max,
      value: (isLightKey(key) ? look[key] : undefined) ?? control.initial,
    })),
    floor: look.floor ?? null,
    backdrop: look.backdrop ?? null,
  }),
  "scene.light": ({ state: { look } }: SceneCtx, input: CommandInputDecoded<"scene.light">) => {
    if (input.mood !== undefined && !MOODS.includes(input.mood))
      throw invalid(`Unknown mood "${input.mood}". Valid: ${MOODS.join(", ")}`);
    const values: Partial<Record<LightKey, number>> = {};
    for (const [key, value] of Object.entries(input.values)) {
      if (!isLightKey(key)) {
        throw invalid(
          `Unknown light control "${key}". Valid: ${Object.keys(LIGHT_CONTROLS).join(", ")}`,
        );
      }
      const { min, max } = LIGHT_CONTROLS[key];
      if (value < min || value > max) throw invalid(`${key} must be within ${min}–${max}.`);
      values[key] = value;
    }
    if (input.mood !== undefined) look.light = input.mood;
    Object.assign(look, values);
    if (input.floor !== undefined) look.floor = input.floor;
    const stored = Object.fromEntries(
      Object.keys(LIGHT_CONTROLS).flatMap((key) => {
        const value = isLightKey(key) ? look[key] : undefined;
        return value === undefined ? [] : [[key, value]];
      }),
    );
    return {
      light: {
        mood: look.light,
        ...(look.floor !== undefined ? { floor: look.floor } : {}),
        ...stored,
      },
    };
  },
  "scene.backdrop": (
    { state: { look } }: SceneCtx,
    input: CommandInputDecoded<"scene.backdrop">,
  ) => {
    if (input.color === "none") delete look.backdrop;
    else look.backdrop = input.color;
    return { backdrop: look.backdrop ?? null };
  },
};
