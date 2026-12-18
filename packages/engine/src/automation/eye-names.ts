// Plain-language names for iris colours, so agents can pick a Creator eye preset without
// rendering all of them. The colours come from the installed colour chart at run time
// (portrait/eye-atlas.ts irisColors); nothing here is derived from it.
export type Rgb = readonly [number, number, number]

const clamp = (x: number) => Math.min(1, Math.max(0, x))

export function hex(rgb: Rgb): string {
  return (
    '#' +
    rgb
      .map(c =>
        Math.round(clamp(c) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

/** Hue in degrees, chroma, saturation and lightness (HSL), from sRGB in 0..1. */
export function hsl([r, g, b]: Rgb): {hue: number; chroma: number; saturation: number; lightness: number} {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    lightness = (max + min) / 2,
    chroma = max - min
  if (chroma < 1e-6) return {hue: 0, chroma: 0, saturation: 0, lightness}
  const saturation = chroma / (1 - Math.abs(2 * lightness - 1))
  const sector = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  return {hue: sector * 60, chroma, saturation, lightness}
}

const brownish = (name: string) => /brown|amber/.test(name)

/**
 * A common eye-colour word for a chart colour: dark brown, brown, amber, hazel, grey-green,
 * green, grey-blue, blue, grey. Iris colours are muted, so small chroma already reads as a hue.
 */
export function irisName(rgb: Rgb): string {
  const {hue, chroma, saturation, lightness} = hsl(rgb)
  const light = lightness > 0.37 ? 'light ' : ''
  if (chroma < 0.015) return light + 'grey'
  if (hue >= 180 && hue < 260) return chroma < 0.12 ? light + 'grey-blue' : 'blue'
  if (hue >= 75 && hue < 180) return chroma < 0.1 ? light + 'grey-green' : 'green'
  if (hue >= 45 && hue < 75) return chroma < 0.06 ? light + 'grey-green' : 'hazel'
  if (hue >= 260 && hue < 330) return 'grey-violet'
  if (lightness < 0.2) return 'dark brown'
  if (hue >= 28 && saturation > 0.55) return 'amber'
  return lightness < 0.33 ? 'brown' : 'light brown'
}

/**
 * Name a Creator eye from its two chart colours. A radial iris has the primary colour around the
 * pupil and the secondary across the rest; a structural one mixes them, the blend weighting the
 * primary.
 */
export function irisSwatch(
  primary: Rgb,
  secondary: Rgb,
  blend: number,
  method: string,
): {name: string; color: string; centre: string | null} {
  if (method === 'Radial') {
    const outer = irisName(secondary),
      centre = irisName(primary)
    if (brownish(outer) || !brownish(centre)) return {name: outer, color: hex(secondary), centre: hex(primary)}
    // A green iris with a brown ring round the pupil is what hazel means.
    const name = /green|hazel/.test(outer) ? 'hazel' : outer + ' with a brown centre'
    return {name, color: hex(secondary), centre: hex(primary)}
  }
  const w = clamp(blend)
  const mix = (d: 0 | 1 | 2) => primary[d] * w + secondary[d] * (1 - w)
  const mixed: Rgb = [mix(0), mix(1), mix(2)]
  return {name: irisName(mixed), color: hex(mixed), centre: null}
}
