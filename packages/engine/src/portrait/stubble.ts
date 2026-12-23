// exhuman: procedural stubble and beard shadow. A tint on the welded head template, like the
// cosmetic accents (accents.ts), so it follows identity, expressions and poses and adds no assets.
// look.stubble (0..100) is the overall density; look.stubbleColor the hair colour (default: the
// scalp hair colour); look.stubbleMustache, ...Chin, ...Jaw, ...Cheeks, ...Neck (0..100) scale
// each zone, and look.stubbleSoul the patch under the lower lip (unset, it follows the chin). look.scalpShade (0..100), independent of the beard, tints the scalp inside the
// hairline with the scalp hair colour: the skin under a fade or a buzz cut.
import {Color} from 'three'
import {lipBounds} from './pigment.ts'
import {hairline} from './scalp.ts'
import {fadeAt, isRooted} from '../hair-studio/rooted.ts'
import {smooth} from './surface.ts'

export const stubbleZones = ['Mustache', 'Chin', 'Jaw', 'Cheeks', 'Neck'] as const
export type StubbleZone = (typeof stubbleZones)[number]
export const stubbleDefaults: Record<StubbleZone, number> = {Mustache: 100, Chin: 100, Jaw: 100, Cheeks: 70, Neck: 45}

type Rgb = {r: number; g: number; b: number}
/** The look keys stubble reads. skin and hairColor arrive as linear THREE.Colors, stubbleColor as #hex. */
export interface StubbleOptions {
  stubble?: number
  stubbleColor?: string | undefined
  hairColor?: Rgb
  skin?: Rgb
  [key: string]: unknown
}
export const colorOf = (options: StubbleOptions): Rgb | undefined =>
  typeof options.stubbleColor === 'string' && /^#[0-9a-f]{6}$/i.test(options.stubbleColor)
    ? new Color(options.stubbleColor)
    : options.hairColor

const sat = (x: number) => Math.min(1, Math.max(0, x))
export const level = (options: StubbleOptions, key: string, fallback: number) => {
  const value = options[key]
  return typeof value === 'number' && Number.isFinite(value) ? sat(value * 0.01) : fallback
}

/** Hair rooted all over the scalp darkens the skin between the roots, less where a clipper took it off. */
function scalpShade(options: StubbleOptions): {level: number; fade: number; height: number} {
  const groom =
    options.hair === 'studio'
      ? (options.groom as {cut?: string; fade?: number; fadeHeight?: number} | undefined)
      : undefined
  return {
    level: level(options, 'scalpShade', isRooted(groom?.cut) || groom?.fade ? 1 : 0),
    fade: groom?.fade ?? 0,
    height: groom?.fadeHeight ?? 50,
  }
}

/** The level of the soul patch; undefined follows the chin. */
export const soulLevel = (options: StubbleOptions): number | undefined =>
  options.stubbleSoul == null ? undefined : level(options, 'stubbleSoul', 1)
/** The chin level at one place: the soul patch's own level inside it. */
export const chinLevel = (chin: number, soul: number | undefined, patch: number): number =>
  soul === undefined ? chin : chin + patch * (soul - chin)

/**
 * Zone weights [mustache, chin, jaw, cheeks, neck] of one place on the neutral template, in
 * millimetres (x across from the midline, y up from 1.6 m, z forward), the frame accents.ts uses.
 */
export function facialZones(anchor: ArrayLike<number>, x: number, y: number, z: number): number[] | undefined {
  if (y > -15 || y < -175 || x > 70 || z < 5 || (x > 58 && z < 35)) return
  // Keep the vermilion and the mouth corners clean.
  let lips = 0
  if (x < 31 && z > 80 && y < -45 && y > -85) {
    const [top, bottom] = lipBounds(anchor, x)
    lips = smooth(top + 1.6, top - 0.2, y) * smooth(bottom - 1.6, bottom + 0.2, y) * smooth(30, 24, x)
  }
  const open = 1 - lips
  // The lower border of the jaw, from below the ear lobe (z 25, y -75) to under the chin
  // (z 115, y -108); below it is the neck.
  const border = -66 - 0.37 * z
  const face = smooth(border - 8, border + 6, y)
  // The beard's upper edge across the cheek: from the sideburn (z 25, y -28) down to the
  // corner of the mouth (z 100, y -60).
  const cheekLine = -17.3 - 0.427 * z
  // Under the nose, sloping down from the nostrils to the corners of the mouth.
  const top = -41 - 0.55 * Math.max(0, x - 11)
  const mustache = open * smooth(top + 2.5, top - 2.5, y) * smooth(-74, -64, y) * smooth(30, 22, x) * smooth(85, 100, z)
  // The bare patches flanking the soul patch soften into the chin.
  const tuft = smooth(10, 3, x)
  const chin =
    open * smooth(-68, -76, y) * smooth(35, 13, x) * smooth(60, 85, z) * face * Math.max(tuft, smooth(-78, -96, y))
  // The side of the face in front of the ear, above the jaw border.
  const side = smooth(14, 28, x) * smooth(12, 33, z) * face * open
  // The cheeks thin out toward the line; the jaw below is full.
  const lower = smooth(cheekLine - 4, cheekLine - 18, y)
  const jaw = side * lower
  const cheeks = side * smooth(cheekLine + 6, cheekLine - 8, y) * (1 - lower)
  const depth = border - y
  const neck = smooth(-3, 4, depth) * smooth(55, 25, depth) * smooth(62, 44, x) * smooth(6, 34, z)
  if (Math.max(mustache, chin, jaw, cheeks, neck) > 0.001) return [mustache, chin, jaw, cheeks, neck]
}
/** The small tuft below the lower lip, inside the chin zone: 0..1. */
export function soulPatch(anchor: ArrayLike<number>, x: number, y: number, z: number): number {
  if (x > 13 || y > -45 || y < -95 || z < 80) return 0
  const below = lipBounds(anchor, x)[1] - y
  return smooth(1, 4, below) * smooth(15, 9, below) * smooth(13, 7, x + Math.max(0, below - 5) * 0.54)
}

/** Per-vertex zone weights: [vertex*3, mustache, chin, jaw, cheeks, neck] rows. */
export function stubbleMasks(anchor: ArrayLike<number>, count = 24049): number[][] {
  const rows: number[][] = []
  for (let i = 0; i < Math.min(count, anchor.length / 3) * 3; i += 3) {
    const zones = facialZones(anchor, Math.abs(anchor[i] * 1000), anchor[i + 1] * 1000 - 1600, anchor[i + 2] * 1000)
    if (zones) rows.push([i, ...zones])
  }
  return rows
}

/**
 * The scalp inside the full hairline of the procedural cuts (scalp.ts), the frame pigment.ts uses for
 * their scalp shadow. Returns [vertex*3, weight] rows.
 */
export function scalpMask(anchor: ArrayLike<number>, count = 24049): number[][] {
  const rows: number[][] = []
  for (let i = 0; i < Math.min(count, anchor.length / 3) * 3; i += 3) {
    const x = anchor[i] * 1000,
      y = anchor[i + 1] * 1000 - 1610,
      z = anchor[i + 2] * 1000 - 10
    if (y < -102 || Math.abs(x) > 85) continue
    const a = Math.atan2(x, z),
      b = Math.atan2(y, Math.hypot(x, z))
    // Halfway between the crop's receding temples and the bun's low, full hairline.
    const w = smooth(-0.06, 0.05, b - 0.5 * (hairline(a, true) + hairline(a, false)))
    if (w > 0.001) rows.push([i, w])
  }
  return rows
}

const grainAt = (i: number) => 0.82 + 0.18 * Math.abs(Math.sin(i * 12.9898) * Math.sin(i * 0.7713))
const ratioOf = (color: Rgb, skin: Rgb) => [
  Math.min(1, color.r / Math.max(skin.r, 1e-3)),
  Math.min(1, color.g / Math.max(skin.g, 1e-3)),
  Math.min(1, color.b / Math.max(skin.b, 1e-3)),
]

export function createStubble(anchor: ArrayLike<number>) {
  const rows = stubbleMasks(anchor)
  let soulRows: Float32Array | undefined
  let scalpRows: number[][] | undefined
  function key(options: StubbleOptions): string {
    const amount = level(options, 'stubble', 0),
      {level: scalp, fade, height} = scalpShade(options)
    if (!amount && !scalp) return ''
    const c = colorOf(options),
      h = options.hairColor
    return [
      amount,
      ...stubbleZones.map(z => level(options, 'stubble' + z, stubbleDefaults[z] * 0.01)),
      c?.r,
      c?.g,
      c?.b,
      soulLevel(options) ?? 'chin',
    ]
      .concat([scalp, fade, height, h?.r, h?.g, h?.b, options.skin?.r, options.skin?.g, options.skin?.b])
      .join('/')
  }
  /** Multiply the stubble and the scalp shade into a linear RGB tint, in place. */
  function apply(tint: Float32Array, options: StubbleOptions): void {
    const skin = options.skin ?? {r: 0.5, g: 0.35, b: 0.28}
    // Short hair over skin: the colour the skin takes where it is densest.
    const shade = (i: number, w: number, ratio: number[]) => {
      for (let d = 0; d < 3; d++) tint[i + d] *= 1 - w + w * ratio[d]
    }
    const amount = level(options, 'stubble', 0)
    const color = colorOf(options)
    if (amount && color) {
      const zones = stubbleZones.map(z => level(options, 'stubble' + z, stubbleDefaults[z] * 0.01))
      const ratio = ratioOf(color, skin)
      const soul = soulLevel(options)
      if (soul !== undefined)
        soulRows ??= Float32Array.from(rows, ([i]) =>
          soulPatch(anchor, Math.abs(anchor[i] * 1000), anchor[i + 1] * 1000 - 1600, anchor[i + 2] * 1000),
        )
      for (const [row, [i, ...masks]] of rows.entries()) {
        let cover = 0
        for (let k = 0; k < masks.length; k++)
          cover = Math.max(cover, masks[k] * (k === 1 ? chinLevel(zones[k], soul, soulRows?.[row] ?? 0) : zones[k]))
        // Follicles vary from vertex to vertex; a fixed hash keeps it stable across edits.
        const w = sat(cover * amount * 0.72 * grainAt(i))
        if (w) shade(i, w, ratio)
      }
    }
    const {level: scalp, fade, height} = scalpShade(options)
    if (scalp && options.hairColor) {
      const ratio = ratioOf(options.hairColor, skin)
      for (const [i, mask] of (scalpRows ??= scalpMask(anchor))) {
        // The shade starts under the first clipped hairs, too short to draw.
        const kept = smooth(0, 0.5, fadeAt(fade, anchor[i + 1]! + 0.022, anchor[i + 2]!, height))
        shade(i, sat(mask * scalp * (options.scalpShade === undefined ? 1.06 : 0.92) * kept * grainAt(i)), ratio)
      }
    }
  }
  return {key, apply}
}
