import type {CrownRow, DentalField, HeadArchive, SmileStyle, TeethSettings} from '../types/head.ts'
// Neutral crown detail, smile response and surface color have separate lifetimes.
// Missing adjustments preserve the authored face and animation.
const field = (id: string, label: string, min = -1, max = 1, step = 0.01): DentalField => ({id, label, min, max, step})
export const crownControls = [
  field('frontPair', 'Front prominence'),
  field('roundness', 'Roundness'),
  field('irregularity', 'Irregularity', 0),
  field('seed', 'Variation seed', 0, 999, 1),
]
export const smileControls = [
  field('gumExposure', 'Gum exposure'),
  field('width', 'Smile width'),
  field('curve', 'Corner lift'),
  field('balance', 'Lower teeth'),
  field('asymmetry', 'Asymmetry'),
  field('thinning', 'Lip thinning'),
  field('cheeks', 'Cheek lift'),
]
export const enamelControls = [field('Whiteness', 'Whiteness'), field('GumTone', 'Gum tone')]
export function checkDentalIdentity(head: {teeth?: unknown; smileStyle?: unknown}): void {
  for (const [values, fields] of [
    [head.teeth, crownControls],
    [head.smileStyle, smileControls],
  ] as [Record<string, number | undefined> | undefined, DentalField[]][]) {
    if (values === undefined) continue
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw Error('Invalid dental identity')
    for (const {id, label, min, max, step} of fields) {
      const value = values[id]
      if (
        value !== undefined &&
        (!Number.isFinite(value) || value < min || value > max || (step === 1 && !Number.isInteger(value)))
      )
        throw Error('Invalid dental setting · ' + label)
    }
  }
}

// Evaluate the original template in the welded head's millimetre frame. A
// continuous falloff keeps both sides of each biting edge together and fades
// into the gum. Never select vertices from the currently deformed smile.
const masks = new WeakMap<object, CrownRow[]>()
const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
function crownMask(db: Pick<HeadArchive, 'fit' | 'toothUV' | 'native'>, start: number, count: number): CrownRow[] {
  if (masks.has(db)) return masks.get(db)!
  const rows: CrownRow[] = [],
    a = db.fit
  for (let i = 0; i < count; i++) {
    const j = start + 3 * i,
      uv = db.toothUV[2 * i + 1]
    if (uv < 0.615) continue
    const axis = (k: number): number =>
      10 * (a[k] * db.native[j] + a[k + 1] * db.native[j + 1] + a[k + 2] * db.native[j + 2] + a[k + 3])
    const x = axis(0),
      r = Math.abs(x),
      y = axis(4),
      z = axis(8),
      upper = uv > 0.801
    const front = smooth((z - 97) / 9) * smooth((22 - r) / 6)
    const fromEdge = upper ? y - 1535.8 : 1534 - y
    const weight = front * smooth((8 - fromEdge) / 7)
    if (!weight) continue
    const pair = upper ? smooth((9.1 - r) / 1.2) : 0
    const corner = upper ? Math.min(1, Math.abs(r - (r < 8.85 ? 4.3 : 11.7)) / (r < 8.85 ? 4.3 : 3)) : 0
    const edge = front * smooth((3.8 - fromEdge) / 3) * smooth((16 - r) / 2) * corner ** 2
    rows.push({j, x, weight, pair, edge, upper})
  }
  masks.set(db, rows)
  return rows
}
export function shapeCrowns(
  db: Pick<HeadArchive, 'fit' | 'toothUV' | 'native'>,
  native: Float32Array,
  start: number,
  count: number,
  teeth: TeethSettings,
): void {
  const {frontPair = 0, roundness = 0, irregularity = 0, seed = 0} = teeth
  if (!frontPair && !roundness && !irregularity) return
  // Two seeded waves shift height and depth smoothly across each arch.
  // Distances below are in mm, converted to native cm at the write.
  for (const {j, x, weight, pair, edge, upper} of crownMask(db, start, count)) {
    const phase = seed * 2.39996 + (upper ? 0 : 1.71)
    const wave = x * (upper ? 0.49 : 0.64) + phase
    const uneven = irregularity * weight
    const lift = uneven * (0.57 * Math.sin(wave) + 0.28 * Math.sin(0.83 * x - phase * 0.63))
    const twist = uneven * (0.69 * Math.cos(wave) + 0.34 * Math.sin(0.97 * x + phase * 0.87))
    const length = frontPair * pair * weight
    native[j + 1] += 0.1 * (lift - 1.55 * length + roundness * (roundness > 0 ? 1.25 : 0.48) * edge)
    native[j + 2] += 0.1 * (twist + 0.85 * length)
  }
}

// Apply the profile once at skinning time. Keep the original input channels
// for clips, eye previews and rig exports that evaluate the same pose again.
const channelMaps = new WeakMap<object, Record<string, number>>()
export function styleSmile(
  db: Pick<HeadArchive, 'raw'>,
  raw: Float32Array,
  style: SmileStyle | undefined,
): Float32Array {
  if (!style) return raw
  let map = channelMaps.get(db)
  if (!map) {
    map = Object.fromEntries(db.raw.map((id, i) => [id, i]))
    channelMaps.set(db, map)
  }
  const left = raw[map.mouthCornerPullL],
    right = raw[map.mouthCornerPullR]
  const amount = Math.min(1, (left + right) / 1.5)
  if (!amount) return raw
  const {gumExposure = 0, width = 0, curve = 0, balance = 0, asymmetry = 0, thinning = 0, cheeks = 0} = style
  const out = raw.slice()
  const add = (id: string, v: number): void => {
    const i = map[id]
    if (i !== undefined && v) out[i] = Math.min(1, Math.max(0, out[i] + v))
  }
  const rise = Math.max(0, gumExposure)
  const up = smooth((rise - 0.46) / 0.54) * amount
  add('mouthUp', up)
  // Lifting the mouth raises the lower lip. Open the jaw slightly to show
  // the front teeth without increasing an already wide jaw opening.
  add('jawOpen', up * Math.max(0, 0.24 - raw[map.jawOpen]))
  for (const side of ['L', 'R']) {
    const pull = side === 'L' ? left : right
    const w = Math.min(1, pull / 0.75)
    const bias = (side === 'L' ? 1 : -1) * asymmetry
    const lift = raw[map['mouthUpperLipRaise' + side]]
    add('mouthUpperLipRaise' + side, w * (gumExposure < 0 ? lift * gumExposure : Math.min(1, rise * 1.85) * (1 - lift)))
    add('noseWrinkle' + side, 0.48 * up)
    add('mouthUpperLipRollOut' + side, 0.16 * up)
    add(
      'mouthLowerLipDepress' + side,
      up * Math.max(0, 0.2 - raw[map['mouthLowerLipDepress' + side]]) + w * 0.55 * balance,
    )
    add('mouthCornerPull' + side, w * (0.16 * bias + 0.38 * Math.min(0, bias)))
    add('mouthCornerUp' + side, 0.14 * up + w * (0.54 * Math.max(0, curve) + 0.22 * Math.max(0, bias)))
    add('mouthCornerDown' + side, w * (0.5 * Math.max(0, -curve) + 0.18 * Math.max(0, -bias)))
    add((width > 0 ? 'mouthCornerWide' : 'mouthCornerNarrow') + side, w * 0.8 * Math.abs(width))
    for (const lip of ['U', 'D'])
      add((thinning > 0 ? 'mouthLipsThin' : 'mouthLipsThick') + lip + side, w * 0.68 * Math.abs(thinning))
    add('eyeCheekRaise' + side, w * 0.58 * cheeks)
  }
  return out
}

// Starting points only. Leave both arches' placement, bite, and wear intact.
export const dentalPresets: Record<string, TeethSettings> = {
  Natural: {},
  'Front pair': {frontPair: 0.72, roundness: 0.48, variation: 0.75},
  Spaced: {spacing: 0.95, variation: 0.75},
  Pointed: {canine: 0.78, variation: 0.5},
  Uneven: {irregularity: 0.68, seed: 7, variation: 0.375},
  Rounded: {roundness: 0.84, variation: 0.75},
}
export function setDentalPreset(head: {teeth?: TeethSettings}, name: string): void {
  const teeth = (head.teeth ??= {})
  for (const key of ['variation', 'variant', 'canine', 'length', 'spacing', ...crownControls.map(c => c.id)])
    delete teeth[key]
  Object.assign(teeth, dentalPresets[name])
}
