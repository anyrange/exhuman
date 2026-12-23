// exhuman: how far each face control goes. Most sliders and rows run -100..100. The ones below go further, so
// that one face can have the thick brows, the hooded lids or the narrow nose of another. 100 still means what it
// meant: a saved face keeps its shape.
export type ControlRange = readonly [min: number, max: number]
const usual: ControlRange = [-100, 100]
const wider: Readonly<Record<string, ControlRange>> = {
  // The PCA of the regions keeps these shapes those of a face, however far they are asked to go.
  faceWidth: [-150, 150],
  browArch: [-200, 200],
  // Wider open than 100 and a blink would leave a slit.
  eyeOpen: [-200, 100],
  eyeWidth: [-200, 200],
  bridge: [-200, 200],
  mouthWidth: [-150, 150],
  mouthHeight: [-150, 150],
  upperLip: [-200, 200],
  lowerLip: [-200, 200],
  jawWidth: [-150, 150],
  chinWidth: [-200, 200],
  // Lids
  lidCover: [-100, 150],
  lidDroop: [-100, 150],
  cornerFold: [-100, 150],
  canthalSpan: [-150, 150],
  // Brow hair
  hairInnerWidth: [-150, 250],
  hairMidWidth: [-150, 250],
  hairOuterWidth: [-150, 250],
  hairGauge: [-100, 200],
  hairStart: [-200, 200],
  hairHead: [-200, 200],
  hairPeak: [-200, 200],
  hairTail: [-200, 200],
}
export const rangeOf = (id: string): ControlRange => (Object.hasOwn(wider, id) ? wider[id]! : usual)
/** The value of a control within its range; anything that is not a number is 0. */
export function within(id: string, value: unknown): number {
  const [min, max] = rangeOf(id)
  return Math.max(min, Math.min(max, Number(value) || 0))
}
