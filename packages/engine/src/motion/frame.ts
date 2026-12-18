// @ts-nocheck -- phase-1 untyped; remove when typed (batch B12)
// A local preview owns its own pose buffers. The editable frame, DNA solve,
// extractions and undo history remain available while it plays.
import {airToes, keepAirToes} from '../dynamics/air-toes.ts'
import {configure} from '../posing/poses.ts'
import {digitAngles} from '../extremities/angles.ts'
import {seatedSolver, seatedExpression} from './sitting.ts'
import {softBodyMotion} from '../epic/soft-body.ts'
import {createPoser} from '../posing/index.ts'
import {normals} from '../math/mesh.ts'
import {facePlayer} from './face-player.ts'
import {digitControls} from '../extremities/controls.ts'
import {createRetargeter} from './retarget.ts'

export function animateIdentity(
  body,
  model,
  s,
  clip,
  {
    bodyTrack = true,
    faceTrack = true,
    captureLocal = false,
    ground = !clip.external,
    retargeter = createRetargeter,
  } = {},
) {
  const bodyMoves = !!clip.body && bodyTrack
  const face = (!clip.external || clip.face) && faceTrack && facePlayer(body, model, s.head, bodyMoves)
  const sample = clip.sampler()
  const expression = clip.seated && face && seatedExpression(body.head.rawControls)
  const rig = bodyMoves ? createPoser({...body, ...model.skin, poseSkin: null}) : null
  const convert = bodyMoves ? (clip.external ? clip.bind(body, model.rest) : retargeter(body, model.rest)) : null
  const seated = bodyMoves && clip.seated && seatedSolver(body, model, s, rig, convert, sample)
  const d = new Float64Array(body.jointNames.length * 9)
  const shades = new Float32Array(model.positions.length)
  let frame, at
  const relax = bodyMoves && !seated && !captureLocal && airToes(body, model, s.digits)
  const physics = bodyMoves ? softBodyMotion(body, model.rest) : null
  function pose(time, seek = false) {
    const keys = sample(time)
    if (expression) expression(keys.raw, time, clip.length)
    const surface = face && face(keys.raw)
    let current
    if (bodyMoves) {
      d.fill(0)
      if (clip.external) convert(time, d)
      else if (!seated) convert(keys.rotations, keys.translations, d)
      const rest = surface ? {...model.rest, ...surface} : model.rest
      const options = {
        channels: d,
        clearance: false,
        ground,
        captureLocal,
        correctives: s.correctives,
        detail: s.custom ? s.detail : null,
      }
      const result = seated ? seated(keys, rest, d, options) : rig(rest, 'a', options)
      physics?.apply(result, time, seek)
      current = {
        ...model,
        ...result,
        seated: !!seated,
        planted: clip.planted,
        rightToe: clip.rightToe,
        rest,
        restPositions: rest.positions,
        head: rest.head,
      }
      if (keys.stance != null) current.stance = keys.stance
      if (keys.pupil != null) current.pupil = keys.pupil
    } else current = surface ? {...model, ...surface} : model
    if (current !== model) current.normals = normals(current.positions, body.triangles, shades)
    if (relax) current = relax(current, true)
    at = time
    frame = current
    return frame
  }
  // A frame is saved as editable joint values. Corrective joints will be
  // solved by the body engine again as the body shape changes.
  function apply(project) {
    if (!frame) throw Error('Choose a preview frame first')
    if (bodyMoves) {
      delete project.poseGround
      project.angles = {}
      project.translations = {}
      project.poseOffsets = {}
      // External sequences include root height. Grounding a retained jump
      // a second time would move the entire skeleton down to the floor.
      if (!ground || seated) project.keepRootHeight = true
      else delete project.keepRootHeight
      // Retain the editable toe sliders and the seat. Subtract their
      // contribution once so a retained pose never bends the toes twice.
      const channels = d.slice()
      if (seated) {
        project.digits = structuredClone(frame.digits)
        const base = new Float64Array(d.length)
        configure(body)(base, 'sitting', {angles: digitAngles(project.digits, undefined, 'sitting')}, model.rest)
        for (let i = 0; i < channels.length; i++) channels[i] -= base[i]
      }
      for (const [i, name] of body.jointNames.entries()) {
        const k = i * 9,
          angles = [channels[k + 3], channels[k + 4], channels[k + 5]].map(x => (x * 180) / Math.PI)
        const offset = [
          channels[k],
          channels[k + 1],
          channels[k + 2],
          channels[k + 6],
          channels[k + 7],
          channels[k + 8],
        ]
        if (angles.some(n => Math.abs(n) > 1e-8)) project.angles[name] = angles
        if (offset.some(n => Math.abs(n) > 1e-10)) project.poseOffsets[name] = offset
      }
      if (!seated)
        for (const c of digitControls)
          if (c.kind === 'pose')
            for (const digits of [project.digits, project.digits.left, project.digits.right]) delete digits[c.id]
      if (frame.airToePose) keepAirToes(project, frame.airToePose)
      project.pose = seated ? 'sitting' : 'a'
      project.amount = 100
    }
    if (face) {
      const raw = {}
      for (const [i, name] of body.head.rawControls.entries())
        if (frame.head.raw[i] !== 0) raw[name] = frame.head.raw[i]
      project.head.expression = {}
      project.head.rawExpression = raw
    }
  }
  return {
    pose,
    apply,
    physics,
    get time() {
      return at
    },
    get model() {
      return frame
    },
    get channels() {
      return d
    },
  }
}
