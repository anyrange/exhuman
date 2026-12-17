import { LIGHT_CONTROLS, type CommandOutput, type LightControl } from "@exhuman/contracts";
import type { Values } from "~/components/inspector/touched";

export type SceneParams = CommandOutput<"scene.params">;

const GROUPS = [
  { name: "Direction", keys: ["lightAngle", "keyElevation"] },
  { name: "Levels", keys: ["exposure", "keyPower", "fillPower", "edgePower", "ambientPower"] },
  { name: "Key light", keys: ["keyShadow", "keyWarmth"] },
] as const;

export interface LightGroup {
  readonly name: string;
  readonly controls: ReadonlyArray<LightControl>;
}

// Controls this panel has not heard of still get a row, at the end.
export const groupLights = (controls: ReadonlyArray<LightControl>): ReadonlyArray<LightGroup> => {
  const known = new Set<string>(GROUPS.flatMap((group) => [...group.keys]));
  return [
    ...GROUPS.map((group) => ({
      name: group.name,
      controls: controls.filter((control) => group.keys.some((key) => key === control.key)),
    })),
    { name: "Other", controls: controls.filter((control) => !known.has(control.key)) },
  ].filter((group) => group.controls.length > 0);
};

const INITIAL = new Map<string, number>(
  Object.entries(LIGHT_CONTROLS).map(([key, control]) => [key, control.initial]),
);

export const initialLight = (control: LightControl) =>
  INITIAL.get(control.key) ?? Math.min(control.max, Math.max(control.min, 0));

export const lightStep = (control: LightControl) => (control.max - control.min <= 10 ? 0.05 : 1);

export const changedLights = (controls: ReadonlyArray<LightControl>) =>
  controls.filter(
    (control) => Math.abs(control.value - initialLight(control)) >= lightStep(control) / 2,
  );

export const MOOD_GRADIENTS: Readonly<Record<string, readonly [top: string, bottom: string]>> = {
  nocturne: ["#384252", "#13151e"],
  daylight: ["#fafafb", "#d6d8df"],
  sand: ["#f0dbc7", "#b89481"],
  graphite: ["#242731", "#08090e"],
  softbox: ["#c5c3bf", "#a3a29e"],
};

export const moodGradient = (mood: string | null) => {
  const colors = mood === null ? undefined : MOOD_GRADIENTS[mood];
  return colors === undefined
    ? undefined
    : `linear-gradient(to bottom, ${colors[0]}, ${colors[1]})`;
};

// Keyed by state path, so `sceneNames` reads these and an event's paths alike.
export const sceneValues = (scene: SceneParams): Values => ({
  "look.light": scene.mood,
  "look.floor": scene.floor,
  "look.backdrop": scene.backdrop,
  ...Object.fromEntries(scene.controls.map((control) => [`look.${control.key}`, control.value])),
});

export const sceneNames = (
  changed: ReadonlyArray<string>,
  controls: ReadonlyArray<LightControl>,
) => [
  ...new Set(
    changed.flatMap((path) => {
      const key = path.startsWith("look.") ? path.slice(5) : "";
      if (key === "light") return ["the mood"];
      if (key === "floor") return ["Ground shadow"];
      if (key === "backdrop") return ["the backdrop"];
      const control = controls.find((entry) => entry.key === key);
      return control === undefined ? [] : [control.label];
    }),
  ),
];
