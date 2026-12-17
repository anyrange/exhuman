// No command reports these controls. They restate the shape half of packages/engine/src/extremities/controls.js;
// shapes.test.ts fails when the two drift.
export interface ShapeControl {
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
}

type Spec = Omit<ShapeControl, "group">;

const percent = (key: string, label: string, min: number, max: number, step = 1): Spec => ({
  key,
  label,
  min,
  max,
  step,
  unit: "%",
});

const mm = (key: string, label: string, min: number, max: number, step = 0.1): Spec => ({
  key,
  label,
  min,
  max,
  step,
  unit: "mm",
});

const degrees = (key: string, label: string, min: number, max: number, step = 0.1): Spec => ({
  key,
  label,
  min,
  max,
  step,
  unit: "°",
});

const channels = (prefix: string): ReadonlyArray<Spec> =>
  ["Red", "Green", "Blue"].map((channel) => ({
    key: `${prefix}${channel}`,
    label: channel,
    min: 0,
    max: 255,
    step: 1,
    unit: "sRGB",
  }));

const inGroup = (group: string, specs: ReadonlyArray<Spec>): ReadonlyArray<ShapeControl> =>
  specs.map((spec) => ({ ...spec, group }));

const tip = (id: string, offset: number): ReadonlyArray<Spec> => [
  percent(`${id}Depth`, "Depth", -18, 22),
  percent(`${id}Taper`, "Tip taper", -18, 24),
  mm(`${id}Offset`, "Side offset", -offset, offset),
  mm(`${id}Pad`, "Tip pad", -1.5, 2),
  percent(`${id}NailLength`, "Nail bed length", -20, 20),
  percent(`${id}NailWidth`, "Nail bed width", -20, 20),
];

const fingerNail = (id: string): ReadonlyArray<Spec> => [
  mm(`${id}NailRoot`, "Cuticle reach", -2, 3.2),
  percent(`${id}NailShoulder`, "Plate width adjustment", -20, 4),
  mm(`${id}NailEdge`, "Free edge adjustment", -4, 4),
  percent(`${id}NailTaper`, "Nail taper adjustment", -50, 50),
  degrees(`${id}NailTilt`, "Side-to-side tilt", -12, 12, 0.5),
];

const thumb: ReadonlyArray<Spec> = [
  mm("thumbPlacement", "Base offset", -7, 7),
  mm("thumbReach", "Base reach", -7, 7),
  mm("thumbWebDepth", "Web depth", -2, 4),
  percent("thumbLength", "Length", -22, 24),
  mm("thumbIpPosition", "IP position", -5, 5),
  percent("thumbWidth", "Width", -20, 20),
  percent("thumbShaftWidth", "Shaft width", -20, 16),
  percent("thumbJointWidth", "IP width", -16, 18),
  ...tip("thumb", 3),
  ...fingerNail("thumb"),
];

const finger = (id: string): ReadonlyArray<Spec> => [
  percent(`${id}Length`, "Length", -22, 24),
  mm(`${id}PipPosition`, "PIP position", -5, 5),
  mm(`${id}DipPosition`, "DIP position", -5, 5),
  percent(`${id}Width`, "Width", -20, 20),
  percent(`${id}ShaftWidth`, "Shaft width", -20, 16),
  percent(`${id}JointWidth`, "PIP width", -16, 18),
  percent(`${id}DistalJointWidth`, "DIP width", -16, 18),
  percent(`${id}JointBias`, "Joint bias toward little finger", -10, 10),
  percent(`${id}PipDefinition`, "PIP definition", 0, 100),
  ...tip(id, 3),
  ...fingerNail(id),
];

const toe = (id: string): ReadonlyArray<Spec> => {
  const big = id === "bigtoe";
  return [
    percent(`${id}Length`, "Length", -22, 24),
    degrees(`${id}Heading`, "Resting angle", big ? -8 : -5, big ? 10 : 5),
    degrees(`${id}TipHeading`, "Tip angle", -18, 18),
    ...(big
      ? [
          mm("bigtoeProminence", "Inner prominence", -1.5, 4),
          degrees("bigtoeRestRoll", "Resting roll", -10, 10),
        ]
      : []),
    percent(`${id}Width`, "Width", -20, 20),
    percent(`${id}ShaftWidth`, "Shaft width", -18, 24),
    percent(`${id}JointWidth`, "Joint width", -18, 24),
    mm(`${id}JointHeight`, "Joint crest height", -1.5, 2.5),
    mm(`${id}JointShift`, "Crest toward little toe", -2.5, 2.5),
    mm(`${id}JointTilt`, "Inner shoulder lift", -3.5, 3.5),
    percent(`${id}PulpWidth`, "Tip fullness", -20, 32),
    percent(`${id}PulpBias`, "Tip bias toward little toe", -20, 20),
    ...tip(id, 1.5),
    mm(`${id}NailLateral`, "Nail toward little toe", -2, 2),
    mm(`${id}NailAxial`, "Nail toward tip", -2, 2),
    mm(`${id}NailInset`, "Nail side margin", 0, 0.8, 0.05),
    percent(`${id}NailSeat`, "Nail bed depth", 0, 100),
    mm(`${id}NailEdge`, "Free edge", -0.6, 3),
    mm(`${id}NailBand`, "Pale edge width", -1, 1.3, 0.05),
    degrees(`${id}NailBandTilt`, "Pale edge toward little toe", -26, 26, 0.5),
    percent(`${id}NailArch`, "Transverse arch", -60, 80),
    percent(`${id}NailCurve`, "Lengthwise arch", -70, 80),
    mm(`${id}NailThickness`, "Plate thickness", -0.2, 0.5, 0.05),
    percent(`${id}NailCorners`, "Corner rounding", -50, 70),
    degrees(`${id}NailTilt`, "Nail tilt", -12, 12, 1),
    percent(`${id}NailPolish`, "Polish intensity", -100, 100),
  ];
};

export const HAND_SHAPES: ReadonlyArray<ShapeControl> = [
  ...inGroup("Wrist", [
    percent("wristWidth", "Width", -15, 20),
    percent("wristDepth", "Depth", -15, 20),
  ]),
  ...inGroup("Palm", [
    percent("palmWidth", "Width", -16, 18),
    percent("palmLength", "Length", -14, 16),
    percent("palmDepth", "Depth", -22, 25),
    mm("thenar", "Thumb pad", -3, 5),
    mm("hypothenar", "Outer pad", -3, 5),
    mm("hypothenarWidth", "Outer palm width", -2, 3),
    mm("knuckleHeight", "Knuckles", -2, 3),
    mm("fingerSpacing", "Finger spacing", -1.5, 4),
  ]),
  ...inGroup("Thumb", thumb),
  ...inGroup("Index", finger("index")),
  ...inGroup("Middle", finger("middle")),
  ...inGroup("Ring", finger("ring")),
  ...inGroup("Little", finger("pinky")),
  ...inGroup("Nails", [
    percent("fingerPlates", "Raised fingernails", 0, 100, 100),
    mm("fingerPlateEdge", "Free edge", 0, 15),
    percent("fingerPlateTaper", "Tip taper", 0, 100),
    percent("fingerPlateArch", "Transverse arch", -60, 80),
    percent("fingerPlateCurve", "Lengthwise curve", -70, 80),
    mm("fingerPlateThickness", "Plate thickness", -0.2, 0.6, 0.05),
    percent("fingerPlateFold", "Cuticle and folds", -100, 100),
    percent("fingerPlateSheer", "Tip translucency", 0, 100),
    percent("fingerPlateCool", "Free edge coolness", -100, 100),
    percent("fingerPlateTint", "Local polish", 0, 100),
    ...channels("fingerPlate"),
    percent("fingerPlateGloss", "Clearcoat gloss", -50, 50),
  ]),
];

export const FOOT_SHAPES: ReadonlyArray<ShapeControl> = [
  ...inGroup("Ankle", [
    percent("ankleWidth", "Width", -15, 18),
    mm("ankleOffset", "Ankle side offset", -5, 5),
    percent("ankleDepth", "Depth", -15, 18),
    mm("ankleBone", "Ankle bones", -2, 2.5),
  ]),
  ...inGroup("Sole", [
    percent("forefootWidth", "Ball width", -14, 16),
    percent("forefootTaper", "Forefoot taper", -15, 14),
    mm("innerBall", "Inner ball fullness", -4, 5),
    mm("outerBall", "Outer ball fullness", -4, 5),
    mm("instepFullness", "Instep fullness", -5, 7),
    percent("ballDepth", "Ball depth", -16, 20),
    percent("heelWidth", "Heel width", -18, 20),
    mm("heelDepth", "Heel projection", -5, 7),
    mm("archHeight", "Arch height", -5, 11),
    percent("archWidth", "Midfoot width", -14, 16),
    mm("archBend", "Midfoot side offset", -5, 5),
    mm("toeWebDepth", "Toe web depth", -4, 7),
    percent("toePacking", "Close-set toes", 0, 100),
    mm("toeJointFullness", "Toe joint fullness", -1, 2.5),
    mm("toeSpacing", "Toe spacing", 0, 2.8),
  ]),
  ...inGroup("Big toe", toe("bigtoe")),
  ...inGroup("Second toe", toe("indextoe")),
  ...inGroup("Third toe", toe("middletoe")),
  ...inGroup("Fourth toe", toe("ringtoe")),
  ...inGroup("Little toe", toe("littletoe")),
  ...inGroup("Nails", [
    percent("toePlates", "Raised nail plates", 0, 100, 100),
    percent("toePlateTint", "Local polish", 0, 100),
    ...channels("toePlate"),
    percent("toePlateGloss", "Clearcoat gloss", -50, 50),
    percent("toePlateFold", "Cuticle and folds", -100, 100),
    percent("toePlateContact", "Sidewall definition", 0, 100),
    percent("toePlateTranslucency", "Free edge translucency", 0, 100),
    percent("toePlateIvory", "Free edge warmth", 0, 100),
    percent("toePlateSatin", "Highlight softness", 0, 100),
  ]),
];

/** Which row a control shows on: the three color channels share one. */
export const shapeRow = (key: string) => key.replace(/(?<=Plate)(Red|Green|Blue)$/, "Color");
