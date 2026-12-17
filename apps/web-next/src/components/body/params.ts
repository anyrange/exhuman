import type { BodyControl, BodyParams } from "@exhuman/contracts";
import type { Values } from "~/components/inspector/touched";

export interface BodyGroup {
  readonly name: string;
  readonly controls: ReadonlyArray<BodyControl>;
}

export const groupControls = (controls: ReadonlyArray<BodyControl>): ReadonlyArray<BodyGroup> => {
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

export const DETAIL_REGIONS = [
  { id: "breasts", title: "Breasts" },
  { id: "glutes", title: "Glutes" },
] as const;
export type DetailRegionId = (typeof DETAIL_REGIONS)[number]["id"];

export const detailId = (region: DetailRegionId, key: string) => `body.${region}.${key}`;
export const measureId = (key: string) => `body.${key}`;

// Only what someone set. The solver moves most other measurements along with every edit, and
// marking those would hide the one that was asked for.
export const bodyValues = (params: BodyParams): Values => ({
  ...Object.fromEntries(
    params.controls.map((control) => [
      measureId(control.key),
      control.pinned ? control.value : null,
    ]),
  ),
  ...Object.fromEntries(
    DETAIL_REGIONS.flatMap(({ id }) =>
      (params.detail?.[id]?.controls ?? []).map((control) => [
        detailId(id, control.key),
        `${control.left ?? 0}|${control.right ?? 0}`,
      ]),
    ),
  ),
  "body.muscleDefinition": params.detail?.muscleDefinition?.value ?? null,
});

export const bodyNames = (params: BodyParams): ReadonlyMap<string, string> =>
  new Map([
    ...params.controls.map((control) => [measureId(control.key), control.label] as const),
    ...DETAIL_REGIONS.flatMap(({ id, title }) =>
      (params.detail?.[id]?.controls ?? []).map(
        (control) =>
          [detailId(id, control.key), `${title} ${control.label.toLowerCase()}`] as const,
      ),
    ),
    ["body.muscleDefinition", "Muscle definition"] as const,
  ]);

// An event names a measurement by its number: `targets.12`.
export const namesInPaths = (params: BodyParams, changed: ReadonlyArray<string>) =>
  changed.flatMap((path) => {
    const [top, id] = path.split(".");
    const control =
      top === "targets" ? params.controls.find((entry) => String(entry.id) === id) : undefined;
    return control?.label ?? [];
  });
