import type {Color} from 'three'
import type {DetailValues} from '../types/hands.ts'

// A common optical response for the living cuticle geometry and the
// surrounding hand in the skin shader. Work in linear RGB in both cases.
const undertone = [-0.148, 0.014, 0.145],
  capillaries = [0.012, -0.351, -0.334]
const vector = (rgb: number[]) => 'vec3(' + rgb.join(',') + ')'
export const handColorGLSL = `
const vec3 handUndertone=${vector(undertone)};
const vec3 handBlood=${vector(capillaries)};
`

export function handTone(color: Color, detail: DetailValues | null | undefined, warmth: number): Color {
  const saturation = (detail?.saturation ?? 0) * 0.0077
  const light = 2 ** ((detail?.lightness ?? 0) * 0.01)
  const cool = (detail?.cool ?? 0) * 0.01
  const grey = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b
  const channel = (x: number, i: number) =>
    Math.max(0, x + (x - grey) * saturation) * light * Math.exp(undertone[i] * cool + capillaries[i] * warmth)
  return color.setRGB(channel(color.r, 0), channel(color.g, 1), channel(color.b, 2))
}
