import type {RGB, SkinSettings} from '../types/skin.ts'
// Scott Prahl, OMLC (Gratzer/Kollias). Molar extinction, 400–700 nm by 10 nm.
// https://omlc.org/spectra/hemoglobin/summary.html
const oxy = [
  266232, 466840, 480360, 246072, 102580, 62816, 44480, 33209.2, 26629.2, 23684.4, 20932.8, 20035.2, 24202.4, 39956.8,
  53236, 43016, 32613.2, 44496, 50104, 14400.8, 3200, 1506, 942, 610, 442, 368, 319.6, 294, 277.6, 276, 290,
]
const deoxy = [
  223296, 303956, 407560, 528600, 413280, 103292, 23388.8, 16156.4, 14550, 16684, 20862, 25773.6, 31589.6, 39036.4,
  46592, 53412, 53788, 45072, 37020, 28324.4, 14677.2, 9443.6, 6509.6, 5148.8, 4345.2, 3750.12, 3226.56, 2795.12,
  2407.92, 2051.96, 1794.28,
]
// Asymmetric analytic CIE fits (Wyman et al.) and Donner/Jensen pigment laws.
// Equal-energy illuminant. All distances below are in millimetres.
const bands = oxy.map((o, i) => {
  const w = 400 + 10 * i
  const bell = (m: number, a: number, b: number) => Math.exp(-0.5 * ((w - m) * (w < m ? a : b)) ** 2)
  const x = 1.056 * bell(599.8, 0.0264, 0.0323) + 0.362 * bell(442, 0.0624, 0.0374) - 0.065 * bell(501.1, 0.049, 0.0382)
  const y = 0.821 * bell(568.8, 0.0213, 0.0247) + 0.286 * bell(530.9, 0.0613, 0.0322)
  const z = 1.217 * bell(437, 0.0845, 0.0278) + 0.681 * bell(459, 0.0385, 0.0725)
  return {x, y, z, eu: 6.6e10 * w ** -3.33, ph: 2.9e14 * w ** -4.75, o, h: deoxy[i]}
})
function integrate(melanin: number, pheo: number, depth: number, blood: number, oxygen: number): RGB {
  let X = 0,
    Y = 0,
    Z = 0
  for (const {x, y, z, eu, ph, o, h} of bands) {
    const epidermis = 2 * depth * melanin * (eu + (ph - eu) * pheo)
    const dermis = blood * (h + (o - h) * oxygen) * ((Math.LN10 * 150) / 645000)
    // Short and long optical paths limit saturation in the blue band.
    const r = Math.exp(-epidermis) * (0.37 * Math.exp(-0.42 * dermis) + 0.63 * Math.exp(-2.4 * dermis))
    X += x * r
    Y += y * r
    Z += z * r
  }
  return [
    3.2406 * X - 1.5372 * Y - 0.4986 * Z,
    -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
    0.0557 * X - 0.204 * Y + 1.057 * Z,
  ]
}
// Relative to the selected albedo, not an inverse fit of a person's anatomy.
export function spectralGain(s: SkinSettings, red: number): RGB {
  const m = 0.036 + 0.145 * (1 - red) ** 3
  const ref = integrate(m, 0.18, 0.08, 0.012, 0.76)
  const mel = s.skinMelanin / 100
  const rgb = integrate(
    m + (mel < 0 ? m * 0.98 : 0.32) * mel,
    s.skinPheo / 100,
    s.skinEpidermis / 1000,
    (s.skinBlood * 0.012) / 35,
    s.skinOxygen / 100,
  )
  const warmth = s.skinWarmth * 0.003,
    olive = s.skinOlive * 0.002
  const tint = [warmth - 0.45 * olive, olive, -warmth - 0.55 * olive]
  // The input swatch already includes wavelength-dependent absorption.
  // Compress additional chroma in log space as optical depth grows, to
  // avoid orange clipping and the inverse blue cast at the light end.
  const ratio = rgb.map((v, i) => Math.log(Math.max(0.006, v / ref[i])))
  const mean = 0.27 * ratio[0] + 0.63 * ratio[1] + 0.1 * ratio[2]
  const chroma = 0.56 / (1 + 0.64 * Math.abs(mean))
  return ratio.map((v, i) => Math.exp(mean + chroma * (v - mean) + tint[i])) as RGB
}
