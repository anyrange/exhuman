import {Color} from 'three'

// How the lit face answers to its pigment, per linear channel: seen = gain * pigment + sheen. Measured on
// the forehead, cheeks and chin in the daylight mood with the natural undertone on, for 14 tones
// from #26191a to #f7d8c8; the fit is within 3 % in every channel below clipping.
const gain = [1.067, 0.936, 0.925] as const
const sheen = 0.0111

/** The pigment (`look.skin`) that makes the lit face show `hex` in a neutral light. */
export function seenTone(hex: string): string {
  const seen = new Color(hex)
  const pigment = [seen.r, seen.g, seen.b].map((v, i) => Math.min(1, Math.max(0.002, (v - sheen) / gain[i]!)))
  return '#' + new Color().fromArray(pigment).getHexString()
}
