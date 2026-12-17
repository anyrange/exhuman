export interface Limb {
  readonly upper: number;
  readonly lower: number;
}

export interface FigurePose {
  readonly arms: { readonly left: Limb; readonly right: Limb };
  readonly legs: { readonly left: Limb; readonly right: Limb };
  readonly lean: number;
}

const both = (upper: number, lower: number) => ({
  left: { upper, lower },
  right: { upper, lower },
});

// Limb angles are degrees outward from straight down, seen from the front.
// They sketch the pose for the picker; the engine owns the real one.
export const FIGURES: Readonly<Record<string, FigurePose>> = {
  study: { arms: both(22, 18), legs: both(3, 2), lean: 0 },
  relaxed: { arms: both(14, 6), legs: both(4, 2), lean: 0 },
  a: { arms: both(45, 45), legs: both(9, 9), lean: 0 },
  t: { arms: both(90, 90), legs: both(6, 6), lean: 0 },
  contrapposto: {
    arms: { left: { upper: 40, lower: -30 }, right: { upper: 12, lower: 8 } },
    legs: { left: { upper: 16, lower: 4 }, right: { upper: 2, lower: 4 } },
    lean: 4,
  },
  stride: {
    arms: { left: { upper: 34, lower: 16 }, right: { upper: 30, lower: 56 } },
    legs: { left: { upper: 26, lower: 22 }, right: { upper: 30, lower: 4 } },
    lean: 0,
  },
  squat: {
    arms: both(74, 96),
    legs: { left: { upper: 62, lower: -14 }, right: { upper: 62, lower: -14 } },
    lean: 0,
  },
  reach: {
    arms: { left: { upper: 152, lower: 164 }, right: { upper: 18, lower: 8 } },
    legs: { left: { upper: 8, lower: 6 }, right: { upper: 4, lower: 4 } },
    lean: -3,
  },
  asianReference: { arms: both(18, 14), legs: both(5, 4), lean: 0 },
  asianFitted: { arms: both(26, 22), legs: both(5, 4), lean: 0 },
  kawaii: {
    arms: { left: { upper: 48, lower: 158 }, right: { upper: 48, lower: 158 } },
    legs: { left: { upper: -2, lower: 12 }, right: { upper: 6, lower: -6 } },
    lean: 3,
  },
};

export type Point = readonly [x: number, y: number];

export interface FigurePoints {
  readonly head: Point;
  readonly neck: Point;
  readonly pelvis: Point;
  readonly arms: ReadonlyArray<readonly [Point, Point, Point]>;
  readonly legs: ReadonlyArray<readonly [Point, Point, Point]>;
}

const DEGREES = Math.PI / 180;

const bend = (from: Point, limb: Limb, side: 1 | -1, upper: number, lower: number) => {
  const step = (start: Point, angle: number, length: number): Point => [
    start[0] + side * Math.sin(angle * DEGREES) * length,
    start[1] + Math.cos(angle * DEGREES) * length,
  ];
  const middle = step(from, limb.upper, upper);
  return [from, middle, step(middle, limb.lower, lower)] as const;
};

// The character faces the viewer, so its left side is drawn on the right.
export const figurePoints = (pose: FigurePose): FigurePoints => {
  const shift = Math.tan(pose.lean * DEGREES) * 11;
  const neck: Point = [12 + shift, 11];
  const pelvis: Point = [12, 22];
  const legs = [
    bend([pelvis[0] + 1.6, pelvis[1]], pose.legs.left, 1, 7, 7),
    bend([pelvis[0] - 1.6, pelvis[1]], pose.legs.right, -1, 7, 7),
  ];
  const lowest = Math.max(...legs.map(([, , foot]) => foot[1]));
  const drop = 36 - lowest;
  const lowered = ([x, y]: Point): Point => [x, y + drop];
  return {
    head: lowered([neck[0] + shift * 0.3, 6]),
    neck: lowered(neck),
    pelvis: lowered(pelvis),
    arms: [
      bend(lowered([neck[0] + 3, neck[1] + 0.6]), pose.arms.left, 1, 5.6, 5.6),
      bend(lowered([neck[0] - 3, neck[1] + 0.6]), pose.arms.right, -1, 5.6, 5.6),
    ],
    legs: legs.map(([hip, knee, foot]) => [lowered(hip), lowered(knee), lowered(foot)] as const),
  };
};
