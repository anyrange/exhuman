export interface ControlDef {
  readonly id: number;
  readonly label: string;
  readonly group: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly base: number;
  readonly heightExp: number;
  readonly fat: number;
  readonly muscle: number;
  readonly masculine: number;
  readonly diagnostic?: boolean;
}

const c = (
  id: number,
  label: string,
  group: string,
  unit: string,
  [min, max, base]: readonly [number, number, number],
  [heightExp, fat, muscle, masculine]: readonly [number, number, number, number] = [0, 0, 0, 0],
  diagnostic = false,
): ControlDef => ({
  id,
  label,
  group,
  unit,
  min,
  max,
  base,
  heightExp,
  fat,
  muscle,
  masculine,
  ...(diagnostic ? { diagnostic } : {}),
});

export const CONTROLS: ReadonlyArray<ControlDef> = [
  c(0, "Height", "Global", "cm", [140, 200, 165], [1, 0, 0, 0]),
  c(1, "Masculine/Feminine", "Global", "", [-3, 3, 1.2]),
  c(2, "Muscularity", "Global", "", [-2, 2, -0.3]),
  c(3, "Fat", "Global", "", [-2, 2, -0.2]),
  c(4, "Across Shoulder", "Upper Torso", "cm", [30, 50, 37], [1, 0.02, 0.04, 0.06]),
  c(5, "Chest", "Upper Torso", "cm", [70, 130, 88], [0.7, 0.09, 0.05, 0.03]),
  c(6, "Underbust", "Upper Torso", "cm", [60, 120, 74], [0.7, 0.1, 0.04, 0.04]),
  c(7, "Bust Span", "Upper Torso", "cm", [14, 26, 18], [0.8, 0.05, 0, -0.02]),
  c(8, "Neck to Waist", "Upper Torso", "cm", [26, 44, 33], [1, 0, 0, 0.01]),
  c(9, "Waist", "Lower Torso", "cm", [55, 120, 70], [0.6, 0.16, 0.02, 0.05]),
  c(10, "High Hip", "Lower Torso", "cm", [70, 125, 84], [0.6, 0.13, 0.02, -0.02]),
  c(11, "Hip", "Lower Torso", "cm", [75, 130, 94], [0.7, 0.11, 0.03, -0.04]),
  c(12, "Neck", "Neck", "cm", [28, 48, 32], [0.5, 0.06, 0.06, 0.07]),
  c(13, "Neck Length", "Neck", "cm", [6, 14, 9], [1, -0.02, -0.02, 0]),
  c(14, "Upper Arm", "Arms", "cm", [20, 45, 27], [0.6, 0.12, 0.09, 0.04]),
  c(15, "Forearm", "Arms", "cm", [18, 35, 23], [0.6, 0.07, 0.07, 0.04]),
  c(16, "Wrist", "Arms", "cm", [13, 20, 15], [0.7, 0.03, 0.02, 0.04]),
  c(17, "Arm Length", "Arms", "cm", [45, 75, 57], [1, 0, 0, 0.01]),
  c(18, "Thigh", "Legs", "cm", [40, 75, 53], [0.6, 0.12, 0.07, -0.02]),
  c(19, "Calf", "Legs", "cm", [28, 48, 34], [0.6, 0.06, 0.06, 0]),
  c(20, "Ankle", "Legs", "cm", [18, 28, 21], [0.7, 0.03, 0.01, 0.02]),
  c(21, "Inseam", "Legs", "cm", [60, 95, 76], [1, 0, 0, 0]),
  c(22, "Body Mass Index", "Diagnostics", "", [14, 40, 20.4], [0, 0, 0, 0], true),
  c(23, "Body Volume", "Diagnostics", "L", [35, 130, 56], [0, 0, 0, 0], true),
];

export const keyOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export const controlByKey = (key: string) =>
  CONTROLS.find(
    (control) => keyOf(control.label) === key.toLowerCase() || String(control.id) === key,
  );

export const round = (value: number) => Math.round(value * 100) / 100;

export type Targets = Readonly<Record<string, number>>;

const globalValue = (targets: Targets, id: number) => targets[id] ?? CONTROLS[id]?.base ?? 0;

const natural = (
  control: ControlDef,
  height: number,
  fat: number,
  muscle: number,
  masculine: number,
) =>
  control.base *
  (height / 165) ** control.heightExp *
  (1 + control.fat * fat + control.muscle * muscle + control.masculine * ((1.2 - masculine) / 3));

export interface Solved {
  readonly fitted: Readonly<Record<number, number>>;
  readonly bounds: Readonly<Record<number, { readonly min: number; readonly max: number }>>;
  readonly estimatedFat: number;
}

export const solve = (targets: Targets): Solved => {
  const height = globalValue(targets, 0);
  const masculine = globalValue(targets, 1);
  const muscle = globalValue(targets, 2);
  let fat = globalValue(targets, 3);
  if (targets[3] === undefined) {
    const pulls = CONTROLS.filter(
      (control) => control.fat > 0.05 && targets[control.id] !== undefined,
    ).map(
      (control) =>
        ((targets[control.id] ?? 0) / natural(control, height, 0, muscle, masculine) - 1) /
        control.fat,
    );
    if (pulls.length > 0) fat = pulls.reduce((sum, pull) => sum + pull, 0) / pulls.length;
  }
  const fitted: Record<number, number> = {};
  const bounds: Record<number, { min: number; max: number }> = {};
  const scale = height / 165;
  for (const control of CONTROLS) {
    const target = targets[control.id];
    const free =
      control.id <= 3
        ? globalValue(targets, control.id)
        : natural(control, height, fat, muscle, masculine);
    const value = target === undefined ? free : target + (free - target) * 0.015;
    fitted[control.id] = round(value);
    bounds[control.id] =
      control.unit === "cm" && control.id !== 0
        ? {
            min: round(control.min * scale ** control.heightExp),
            max: round(control.max * scale ** control.heightExp),
          }
        : { min: control.min, max: control.max };
  }
  const weight = 21 * (1 + 0.35 * fat + 0.12 * muscle) * (height / 100) ** 2;
  fitted[22] = round(weight / (height / 100) ** 2);
  fitted[23] = round(weight * 0.98);
  return { fitted, bounds, estimatedFat: fat };
};

export const DETAIL_CONTROLS = [
  { key: "size", label: "Size" },
  { key: "projection", label: "Projection" },
  { key: "lift", label: "Lift" },
  { key: "spacing", label: "Spacing" },
] as const;
