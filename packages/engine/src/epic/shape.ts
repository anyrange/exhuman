import {updateHelpers} from './bind.ts'
import {normals, extent} from '../math/mesh.ts'
import {tapeSamples, readMeasures} from './tapes.ts'
import {makeFitter} from './solve.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {RestShape} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {ContourTargets, FitOptions, ShapeInput} from '../types/epic.ts'

// Evaluate the sparse identity basis in its native centimetres. Joint-only
// components have already been propagated through the full skin during packing.
export function deform(
  data: Pick<EpicArchive, 'base' | 'basis' | 'basisOffsets' | 'basisIds'>,
  raw: NumericArray,
  out: Float32Array = new Float32Array(data.base.length),
): Float32Array {
  const {base, basis, basisOffsets, basisIds} = data
  for (let i = 0, q = 0; i < base.length; i += 3, q++) {
    let x = 0,
      y = 0,
      z = 0
    for (let j = basisOffsets[q]; j < basisOffsets[q + 1]; j++) {
      const w = raw[basisIds[j]],
        k = j * 3
      x = Math.fround(x + Math.fround(basis[k] * w))
      y = Math.fround(y + Math.fround(basis[k + 1] * w))
      z = Math.fround(z + Math.fround(basis[k + 2] * w))
    }
    out[i] = base[i] + x
    out[i + 1] = base[i + 1] + y
    out[i + 2] = base[i + 2] + z
  }
  return out
}

function estimateJoints(data: EpicArchive, p: NumericArray, raw: NumericArray): Float32Array {
  const {jointBase, jointBasis, shapeCount} = data
  const joints = new Float32Array(jointBase.length)
  for (let i = 0, q = 0; i < joints.length; i++) {
    let v = jointBase[i]
    for (let j = shapeCount; j < raw.length; j++) v += jointBasis[q++] * raw[j]
    joints[i] = v
  }
  updateHelpers(data, p, joints)
  return joints
}

function metric(p: Float32Array, floor: number, start = 0): void {
  for (let k = start; k < p.length; k += 3) {
    p[k] *= 0.01
    p[k + 1] = (p[k + 1] - floor) * 0.01
    p[k + 2] *= 0.01
  }
}
export function createShape(data: EpicArchive) {
  const ref = tapeSamples(data, data.base, normals(data.base, data.triangles))
  const fitter = makeFitter(data, ref)
  const neutral = readMeasures(data, ref, data.base, new Float64Array(data.rawNames.length))
  function evaluate(solved: ShapeInput, _options = {}): RestShape {
    const {x, raw} = solved
    const positions = deform(data, raw)
    const joints = estimateJoints(data, positions, raw)
    const floor = positions[3 * data.contours[0].vertex![0] + 1]
    for (let k = 1; k < positions.length; k += 3) positions[k] -= floor
    const n = normals(positions, data.triangles)
    const samples = solved.samples || tapeSamples(data, positions, n)
    const values = solved.values || readMeasures(data, samples, positions, raw)
    const [bottom, top] = extent(positions)
    metric(positions, 0)
    metric(joints, floor, 3)
    return {
      positions,
      joints,
      rotations: data.jointRotation,
      globals: new Float32Array(fitter.globalFor(raw)),
      x,
      raw,
      normals: n,
      samples,
      values,
      stature: top - bottom,
    }
  }
  function fit(targets: ContourTargets, options: FitOptions = {}): RestShape {
    const initial = fitter.solve(targets, options)
    let m = evaluate(initial)
    for (let i = 0; i < (options.refine || 0); i++) {
      const next = fitter.solve(targets, {...options, samples: m.samples, initial: m.x})
      m = evaluate(next)
    }
    return m
  }
  return {fit, evaluate, neutral, fitter, ref}
}
