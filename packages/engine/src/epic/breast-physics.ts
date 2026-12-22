import {Vector3} from 'three'
import {clamp} from '../math/mesh.ts'
import {makeCage, settleCages, cageMotion} from './soft-body.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {TissuePhysics, TissueSettings} from '../types/state.ts'
import type {BreastPatch, Cage, CageBindingCache, SculptedRest} from '../types/epic.ts'

function cage(
  surface: Float32Array,
  patch: BreastPatch,
  settings: TissueSettings,
  base: Float32Array,
  bindings: CageBindingCache | undefined,
): Cage {
  const {center, sign, side, points} = patch
  const controls = settings[side] || {},
    cfg = settings.physics as TissuePhysics
  const apex = new Vector3().fromArray(surface, center)
  const foot = points.reduce((best, p) => (p.foldDistance < best.foldDistance ? p : best))
  const depthAt = (p: Float32Array): number =>
    0.89 * (p[center + 2] - p[foot.i + 2]) + 0.45 * sign * (p[center] - p[foot.i])
  const growth = depthAt(surface) - depthAt(base)
  const depth = clamp(0.027 + depthAt(surface), 0.031, 0.111)
  const span = clamp(Math.abs(base[center]), 0.064, 0.115)
  const width = clamp(
    0.018 + 0.54 * span + 0.00032 * (controls.size || 0) + 0.00042 * (controls.width || 0),
    0.042,
    0.098,
  )
  const height = clamp(0.038 + 0.37 * span + 0.00029 * (controls.size || 0), 0.048, 0.1)
  const normal = new Vector3(0.39 * sign, 0, 0.921).normalize()
  const tangent = new Vector3(normal.z * sign, 0, -0.39).normalize()
  // Existing bodies were modelled upright. Remove an estimated fraction
  // of their original load, leaving the newly added volume unsupported.
  const preload = clamp(0.54 - (0.35 * growth) / 0.025, 0.12, 0.72)
  return makeCage(
    {
      apex,
      normal,
      tangent,
      width,
      height,
      depth,
      points,
      sign,
      preload,
      mu: 550 * Math.pow(6, (cfg.firmness - 50) / 50),
      damping: 4 + 0.32 * cfg.damping,
      support: cfg.support * 0.01,
      gravity: 9.81 * (1 + 0.008 * (controls.gravity || 0)),
    },
    bindings,
  )
}

export function settleBreasts(
  p: Float32Array,
  patches: BreastPatch[],
  settings: TissueSettings,
  base: Float32Array,
  bindings: CageBindingCache | undefined,
): Cage[] {
  return settleCages(
    p,
    patches.map(patch => cage(p, patch, settings, base, bindings)),
  )
}

export function breastMotion(body: Pick<EpicArchive, 'jointNames'>, rest: SculptedRest) {
  return cageMotion(body, rest, rest.breastCages as Cage[] | null | undefined, 'spine_04')
}
