import type {BodyTargets, EpicEngine, EpicSolveOptions, PoseId} from '../types/engine.ts'
import type {EpicFrame, RestShape} from '../types/frame.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {HeadSettings} from '../types/state.ts'
import type {HeadPresetIndex, ProjectionEntry} from '../types/epic.ts'

function ungroundedHeight(body: EpicEngine, raw: NumericArray): number {
  const i = body.contours[0].vertex![0]
  let y = 0
  for (let j = body.basisOffsets[i]; j < body.basisOffsets[i + 1]; j++) {
    y = Math.fround(y + Math.fround(body.basis[3 * j + 1] * raw[body.basisIds[j]]))
  }
  return 0.01 * Math.fround(body.base[3 * i + 1] + y)
}

// The .uasset stores the full evaluated pose-neutral result. The residual
// path uses saved + (new projected - old projected), so every constant
// vertex, seam, face and bind offset stays in the original rest frame.
// EvaluateState applies scale to both vertices and joint translations,
// then optionally places the heel on the origin. One preset disables that
// step, so undo the projection's heel adjustment for its two evaluations.
export function projectedState(body: EpicEngine, entry: ProjectionEntry) {
  const scale = entry.scale!,
    id = entry.faceId ?? 'ue:' + entry.name
  if (!(scale > 0 && Number.isFinite(scale))) throw Error('Invalid stored uniform scale.')
  let previous: RestShape | undefined, positions!: Float32Array, joints!: Float32Array
  function evaluate(targets: BodyTargets, pose: PoseId, options: EpicSolveOptions): EpicFrame {
    const projected: BodyTargets = {}
    for (const [key, value] of Object.entries(targets)) {
      if (!Number.isFinite(value)) continue
      projected[key] = body.contours[key as `${number}`]?.type === 'Semantic' ? value : Math.fround(value / scale)
    }
    const head =
      options.head ??
      entry.head ??
      ((body.head as HeadPresetIndex | undefined)?.nativePresets?.[id] ? ({preset: id} as HeadSettings) : undefined)
    const m = body.evaluate(projected, pose, {...options, head})
    if (m.rest !== previous) {
      const y = entry.floor ? 0 : ungroundedHeight(body, m.raw)
      positions = new Float32Array(m.restPositions.length)
      for (let k = 0; k < positions.length; k++) positions[k] = scale * (m.restPositions[k] + (k % 3 === 1 ? y : 0))
      joints = Float32Array.from(m.restJoints, (v, k) => (k < 3 ? v : scale * (v + (k % 3 === 1 ? y : 0))))
      previous = m.rest
    }
    return {...m, restPositions: positions, restJoints: joints, headMultiplier: scale}
  }
  return {
    ...body,
    get head() {
      return body.head
    },
    evaluate,
  }
}
