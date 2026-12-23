import {Vector3} from 'three'
import {smooth} from '../math/mesh.ts'
import {linearPng} from '../platform/linear-png.ts'
import {buildShell, shellSettings} from './fitted-shell.ts'
import {growPattern, releaseDamageChart} from './knit-damage.ts'
import {stockingDetail} from './stocking-pack.ts'
import type {GarmentItem} from '../types/state.ts'
import type {HosieryBody} from '../types/night-dresses.ts'
import type {DamageSide} from '../types/damage.ts'
import type {FittedBody, FittedShell} from '../types/knit.ts'

// Keep the yarn directions in the existing stocking chart, in metres.
// Three tiles with nine diamonds each close exactly over the .36 m seam.
let net: string | undefined, density: string | undefined
function diamondMap() {
  if (net) return net
  const size = 360,
    pixels = new Uint8Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) * 9) / size,
        v = ((y + 0.5) * 7) / size
      const a = Math.abs(u + v - Math.round(u + v)),
        b = Math.abs(u - v - Math.round(u - v))
      const knot = 1 - smooth(0.05, 0.12, Math.max(a, b))
      const thread = 1 - smooth(0.037, 0.072, Math.min(a, b) - knot * 0.025)
      pixels[y * size + x] = Math.round(64 + 191 * thread)
    }
  net = 'data:image/png;base64,' + btoa(String.fromCharCode(...linearPng(pixels, size, size)))
  return net
}

// The same number of loops spreads farther apart above the knee. V is
// vertical distance in the neutral pattern so the density travels with it.
// Return to full coverage at both tile edges, including under the instep.
function legDensity() {
  if (density) return density
  const rows = 256,
    pixels = new Uint8Array(rows)
  for (let y = 0; y < rows; y++) {
    const height = 1 - (y + 0.5) / rows
    const spread = smooth(0.405, 0.585, height) * (1 - smooth(0.71, 0.81, height))
    pixels[y] = Math.round(255 - 33 * spread)
  }
  density = 'data:image/png;base64,' + btoa(String.fromCharCode(...linearPng(pixels, 1, rows)))
  return density
}

// Locate the front of the leg in the same rest chart used by the Tear tool.
// Only the design is constant. The editable anchors belong to this wearer.
function legPoint(shell: FittedShell, side: string, u: number, v: number): Vector3 | undefined {
  const {
    geometry,
    keys,
    attrs: {uv},
    restFaces,
    baseVertex,
    ref,
  } = shell
  let face: number | undefined,
    best = 0.015 ** 2
  for (const {start, count, materialIndex} of geometry.groups) {
    if (keys[materialIndex!] !== 'leg') continue
    for (let i = start; i < start + count; i += 3) {
      const a = restFaces[i],
        b = restFaces[i + 1],
        c = restFaces[i + 2]
      if ((side === 'l') !== ref[3 * baseVertex[a]] > 0) continue
      const dy = (uv[2 * a + 1] + uv[2 * b + 1] + uv[2 * c + 1]) / 3 - v
      if (dy * dy >= best) continue
      const dx = (uv[2 * a] + uv[2 * b] + uv[2 * c]) / 3 - u
      const d = dx * dx + dy * dy
      if (d < best) {
        best = d
        face = i
      }
    }
  }
  if (face === undefined) return
  const center = new Vector3(),
    point = new Vector3()
  for (let i = face; i < face + 3; i++) center.add(point.fromArray(ref, 3 * baseVertex[restFaces[i]]))
  return center.multiplyScalar(1 / 3)
}

function placeRuns(body: HosieryBody & FittedBody, settings: ReturnType<typeof shellSettings>) {
  const shell = buildShell(body, null, settings),
    marks = []
  try {
    for (const [side, u, v, width, length, hole, angle, run] of [
      ['r', -0.012, 0.654, 0.085, 0.085, 2, 0.05, 4],
      ['r', 0.018, 0.573, 0.138, 0.086, 5, -0.34, 1],
      ['r', 0.008, 0.508, 0.161, 0.132, 6, -0.02, 5],
      ['r', 0.037, 0.278, 0.036, 0.052, 4, 0.42, 1],
      ['l', 0.022, 0.657, 0.126, 0.085, 5, 0.32, 4],
      ['l', 0.026, 0.59, 0.143, 0.101, 6, 0.12, 3],
      ['l', -0.018, 0.214, 0.106, 0.135, 5, -0.07, 0],
      ['l', 0.126, 0.356, 0.148, 0.1, 6, 0.4, 1],
    ] as [DamageSide, number, number, number, number, number, number, number][]) {
      const center = legPoint(shell, side, u, v)
      if (!center) continue
      const [mark] = growPattern(shell, [], {center, side, region: 'leg'})
      if (!mark) continue
      const tangent = new Vector3().fromArray(mark.tangent)
      tangent.applyAxisAngle(new Vector3().fromArray(mark.normal), angle)
      Object.assign(mark.pattern!, {hole, run, stretch: 1.06})
      marks.push({...mark, id: marks.length + 1, width, length, tangent: tangent.toArray()})
    }
    return marks
  } finally {
    releaseDamageChart(shell)
    shell.geometry.dispose()
  }
}

// Only the neutral chart determines these anchors. Keep its most recent cut
// per body, and give every editable pair its own marks, vectors and patterns.
const placements = new WeakMap<
  HosieryBody,
  {key: string; anchor: unknown; triangles: unknown; marks: ReturnType<typeof placeRuns>}
>()
function addRuns(item: GarmentItem, body?: HosieryBody): void {
  if (!stockingDetail || !body?.anchor || !body.triangles) return
  const settings = shellSettings(item),
    key = JSON.stringify(settings)
  let saved = placements.get(body)
  if (saved?.key !== key || saved.anchor !== body.anchor || saved.triangles !== body.triangles) {
    saved = {
      key,
      anchor: body.anchor,
      triangles: body.triangles,
      marks: placeRuns(body as HosieryBody & FittedBody, settings),
    }
    placements.set(body, saved)
  }
  if (saved.marks.length) item.damageBake = {version: 1, chart: 1, generator: 2, marks: structuredClone(saved.marks)}
}

/** Thick matte tights, through which no skin shows. */
export function dyeOpaqueTights({regions}: GarmentItem): void {
  for (const region of Object.values(regions))
    if (region.material.shader === 'hosiery')
      Object.assign(region.material, {
        color: '#131112',
        roughness: 0.95,
        opacity: 1,
        frostBodyCoverage: 1,
        frostFootCoverage: 1,
        pearlStrength: 0,
        pearlGlintStrength: 0,
        specularStrength: 0.012,
        rimTransmission: 0,
      })
}

// Only tune the fitted shell included in the looks. Leave loose hosiery presets untouched.
export function dyeNightTights(item: GarmentItem, ids: string[], body?: HosieryBody): void {
  const heavy = ids.includes('knitCrew') || ids.includes('knitTuck')
  const netted = ids.includes('cutoff'),
    runs = ids.includes('slipDress')
  const light = ids.includes('tourTee') || runs
  for (const [key, region] of Object.entries(item.regions)) {
    if (region.material.shader !== 'hosiery') continue
    const foot = key === 'heel' || key === 'toe'
    Object.assign(region.material, {
      color: netted ? '#0d0808' : heavy ? '#100b0a' : '#170f0d',
      roughness: 0.84,
      specularStrength: heavy ? 0.034 : 0.052,
      pearlStrength: heavy ? 0.022 : 0.03,
      pearlGlintStrength: 0.18,
      rimTransmission: 0.036,
      opacity: foot ? 0.99 : netted ? 0.994 : heavy ? 1 : light ? 0.9 : 0.917,
      frostBodyCoverage: netted ? 0.987 : heavy ? 1 : light ? 0.9 : 0.926,
      frostFootCoverage: 0.985,
      thinningStretch: 44,
    })
    if (netted && !foot) Object.assign(region.material, {mapScale: 3 / 0.36, opacityMap: diamondMap()})
    if (!netted && !foot) Object.assign(region.material, {mapScale: 1, opacityMap: legDensity()})
  }
  if (runs) addRuns(item, body)
}
