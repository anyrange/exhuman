// The points of MediaPipe's face mesh by what they lie on.

export type Point = readonly [x: number, y: number]

export interface Face {
  /** In pixels of the picture that was searched. 0..467 lie on the skin, 468..477 on the irises. */
  readonly points: ReadonlyArray<Point>
  /** Degrees the head is turned, positive towards the left edge of the picture. */
  readonly turn: number
}

/** The points that make up each feature. */
export const FEATURES = {
  jaw: [323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93],
  eyes: [
    263, 249, 390, 373, 374, 380, 381, 382, 362, 466, 388, 387, 386, 385, 384, 398, 33, 7, 163, 144, 145, 153, 154, 155,
    133, 246, 161, 160, 159, 158, 157, 173,
  ],
  brows: [276, 283, 282, 295, 285, 300, 293, 334, 296, 336, 46, 53, 52, 65, 55, 70, 63, 105, 66, 107],
  // Not the bridge: from the front the finder cannot tell how far up it a point lies.
  nose: [1, 2, 4, 98, 97, 327, 326, 64, 294, 48, 278, 115, 344, 220, 440, 45, 275, 129, 358],
  mouth: [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 185, 40, 39, 37, 0, 267, 269, 270, 409, 78, 95, 88, 178, 87, 14,
    317, 402, 318, 324, 308, 191, 80, 81, 82, 13, 312, 311, 310, 415,
  ],
} as const
export type Feature = keyof typeof FEATURES
export const FEATURE_NAMES = Object.keys(FEATURES) as Feature[]
/** Often under a fringe, where the finder guesses. */
export const HAIRLINE = [10, 338, 297, 332, 284, 251, 21, 54, 103, 67, 109, 151, 337, 299, 333, 298, 68, 104, 69, 108]
/** Between brows and chin: the length every face error is measured in. */
export const TOP = 168
export const CHIN = 152
export const SKIN_POINTS = 468
export const faceLength = ({points}: Pick<Face, 'points'>) =>
  Math.hypot(points[TOP]![0] - points[CHIN]![0], points[TOP]![1] - points[CHIN]![1])

/** Runs of points and where the point of the other side is: [first, its partner, how many]. */
const SIDES = [
  [3, 248, 1],
  [7, 249, 1],
  [20, 250, 74],
  [95, 324, 56],
  [153, 380, 11],
  [165, 391, 3],
  [169, 394, 6],
  [176, 400, 19],
  [196, 419, 1],
  [198, 420, 1],
  [201, 421, 47],
  [468, 473, 1],
  [469, 476, 1],
  [470, 475, 1],
  [471, 474, 1],
  [472, 477, 1],
] as const
/** The point of the other half of the face, by point; itself on the middle line. */
export const OTHER_SIDE = (() => {
  const out = Array.from({length: 478}, (_, i) => i)
  for (const [first, partner, count] of SIDES)
    for (let k = 0; k < count; k++) {
      out[first + k] = partner + k
      out[partner + k] = first + k
    }
  return out
})()
