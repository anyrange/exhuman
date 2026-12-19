import {fitTemplate} from './fit.ts'
import {writeDNA} from '../epic/package-writer.ts'
import {readIdentity} from '../epic/identity-files.ts'
import {project, faceSettings} from '../app/models.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {CreatorRoot, EditorState} from '../types/state.ts'
import type {BodyConform, ConformMesh, ConformOptions, ConformPart, NeutralFrame, TemplateFit} from '../types/B05.ts'

export function rigFromFile(
  b: Pick<EpicEngine, 'jointNames'>,
  mesh: ConformMesh | null | undefined,
): {jointsCm: Float32Array; rotations: Float32Array} | null {
  const map = mesh?.joints
  if (!map?.size || !b.jointNames.every(id => map.has(id))) return null
  const jointsCm = new Float32Array(342 * 3),
    rotations = new Float32Array(342 * 4)
  for (const [i, id] of b.jointNames.entries()) {
    const {position, rotation} = map.get(id)!
    if (!position?.every(Number.isFinite) || !rotation?.every(Number.isFinite))
      throw Error('Invalid joint transform on ' + id)
    jointsCm.set(
      position.map(x => 100 * x),
      3 * i,
    )
    rotations.set(rotation, 4 * i)
  }
  return {jointsCm, rotations}
}
export function grounded(
  fit: Pick<TemplateFit, 'restPositionsCm' | 'restJointsCm'>,
  b: Pick<EpicEngine, 'contours'>,
  fitPose: boolean,
): {positions: Float32Array; joints: Float32Array} {
  const positions = Float32Array.from(fit.restPositionsCm, x => x * 0.01)
  const joints = Float32Array.from(fit.restJointsCm, x => x * 0.01)
  if (fitPose) {
    const height = positions[3 * b.contours[0].vertex![0] + 1]
    for (let i = 1; i < positions.length; i += 3) positions[i] -= height
    for (let i = 4; i < joints.length; i += 3) joints[i] -= height
  }
  return {positions, joints}
}
export async function conformBody(
  b: EpicEngine,
  part: ConformPart,
  options: ConformOptions = {},
): Promise<BodyConform> {
  const {fitPose = false, joints = 'fit'} = options
  const estimateJoints = !!options.estimateJoints && joints === 'fit'
  const rig = rigFromFile(b, part.mesh)
  if (joints === 'import' && (!rig || fitPose))
    throw Error('Import joints requires a neutral GLB with the matching 342-joint rig.')
  const state = await fitTemplate(b, part.positions, {
    ids: part.ids,
    fitPose,
    estimateJoints,
    signal: options.signal,
    jointRotations: fitPose && options.useRotations && rig ? rig.rotations : null,
    jointsCm: joints === 'import' ? rig!.jointsCm : null,
  })
  if (!(state.scale > 0.05 && state.scale < 10) || !state.restPositionsCm.every(Number.isFinite))
    throw Error('The fit failed. Check the mesh units and choose the correct pose.')
  const {positions, joints: centres} = grounded(state, b, fitPose)
  if (joints === 'import') centres.set(rig!.jointsCm.map(x => x * 0.01))
  return {
    ...state,
    positions,
    centres,
    rotations: joints === 'import' ? rig!.rotations : estimateJoints ? state.restRotations : null,
    variant: part.slot,
  }
}
// Build a new, reversible calibrated identity. Retain the original geometry
// in native DNA and use the fit vector as the baseline for future edits.
export async function bakeBody(
  b: EpicEngine,
  fit: Pick<BodyConform, 'prior' | 'raw' | 'scale' | 'variant' | 'positions' | 'centres' | 'rotations'>,
  name: string,
  current: Omit<NeutralFrame, 's'>,
  options: ConformOptions = {},
) {
  const state = project('neutral') as unknown as EditorState
  state.name = name
  state.pose = 'a'
  state.parametric = true
  state.prior = fit.prior
  state.sourceRaw = Array.from(fit.raw)
  state.scale = fit.scale
  state.head = fit.variant === 'combined' ? structuredClone(options.head || faceSettings()) : faceSettings()
  const rest = b.evaluate({}, 'a', {prior: state.prior, sourceRaw: state.sourceRaw, reference: true})
  const keepMesh = options.replaceMesh === false,
    keepJoints = options.joints === 'keep'
  const frame = {
    ...rest,
    restPositions: keepMesh ? current.restPositions : fit.positions,
    restJoints: keepJoints ? current.restJoints : fit.centres,
    restRotations: keepJoints ? current.restRotations : (fit.rotations ?? rest.restRotations),
  }
  const variant = keepMesh ? 'combined' : fit.variant!
  if (keepMesh) state.head = structuredClone(options.head || faceSettings())
  const bytes = await writeDNA(b, variant, frame, state)
  const file = await readIdentity(b as unknown as CreatorRoot, 'body', bytes)
  if (!file.state) throw Error('The fitted control vector could not be saved. Check the pose or surface scale.')
  return {state: file.state, bytes, name, file}
}
