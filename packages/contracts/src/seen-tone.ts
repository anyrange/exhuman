// The pigment behind a skin color that was read from a picture. Here because the engine sets it and the
// daemon asks whether a character has it already.

// How the lit face answers to its pigment, per linear channel: seen = gain * pigment + sheen. Measured on
// the forehead, cheeks and chin in the daylight mood with the natural undertone on, for 14 tones
// from #26191a to #f7d8c8; the fit is within 3 % in every channel below clipping.
const GAIN = [1.067, 0.936, 0.925] as const
const SHEEN = 0.0111

const linear = (c: number) => (c < 0.04045 ? c * 0.0773993808 : (c * 0.9478672986 + 0.0521327014) ** 2.4)
const encoded = (c: number) => (c < 0.0031308 ? c * 12.92 : 1.055 * c ** 0.41666 - 0.055)

/** The pigment (`look.skin`) that makes the lit face show `hex` in a neutral light. */
export const seenTone = (hex: string): string =>
  '#' +
  GAIN.map((gain, i) => {
    const seen = linear(Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255)
    const pigment = Math.min(1, Math.max(0.002, (seen - SHEEN) / gain))
    return Math.round(encoded(pigment) * 255)
      .toString(16)
      .padStart(2, '0')
  }).join('')
