// The character's own portrait beside a person's: taken from where the picture was taken.
import {InvalidInput} from '@exhuman/contracts'
import {character} from '../commands/controls.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {PhotoPlanes} from '../skin/photo-map.ts'
import {fitFace, type Camera} from './face.ts'
import {faceLength, type Face} from './face-points.ts'
import {findFace} from './landmarks.ts'
import {cameraPosition, project} from './project.ts'
import type {Person} from './references.ts'
import {facingOf, readComplexion, together, type HeadMesh} from './skin.ts'
import {attach, HEAD_VERTICES, headTriangles, shoot, withTrueJaw, type Shot} from './stage.ts'

const CLOSE = [600, 800] as const

export interface CloseUp {
  readonly shot: Shot
  readonly face: Face | null
}

/** The character's face from this camera, with the finder's points on it. */
export async function closeUp(h: EngineApi, {azimuth, elevation, distance}: Camera): Promise<CloseUp> {
  const {model, body} = character(h)
  const chin = model.positions[3 * 16958 + 1]!,
    top = model.positions[3 * 16642 + 1]!
  const far = Math.max(0.8, Math.min(2.6, distance)),
    size = Math.max(1, Math.min(1.8, far / 1.3))
  const orbit = {azimuth, elevation, target: [0, (chin + top) / 2 - 0.02, 0.05] as const, distance: far}
  const shot = await shoot(h, orbit, Math.round(CLOSE[0] * size), Math.round(CLOSE[1] * size))
  const found = await findFace(shot.canvas, {left: 0, top: 0, right: shot.canvas.width, bottom: shot.canvas.height})
  return {shot, face: found && withTrueJaw(shot, found, model.positions, body.triangles)}
}

/** Smaller faces show no skin, only its colour. */
export const SKIN_FACE = 130
/** Degrees a face may be turned for the finder to place its points well. */
const TURNED = 50

export const showsSkin = (person: Person): person is Person & {face: Face} =>
  person.face !== null && faceLength(person.face) >= SKIN_FACE && Math.abs(person.face.turn) < TURNED

/** Finds from where a picture was taken, judged by the face as it is now, and looks at the character from there. */
async function sameView(h: EngineApi, face: Face): Promise<CloseUp & {readonly face: Face; readonly camera: Camera}> {
  const turned = Math.abs(face.turn) >= 20
  let camera: Camera = {azimuth: turned ? face.turn : 0, elevation: 0, distance: 1.3}
  let seen = await closeUp(h, camera)
  for (let look = 0; look < 2; look++) {
    if (!seen.face)
      throw new InvalidInput({
        reason: "The character's own face is hidden, so the picture cannot be laid on it.",
        hint: 'Take off hats, masks and glasses (exh clothing.list), then try again.',
      })
    const {positions} = character(h).model
    const mid = (axis: number) => (positions[3 * 2935 + axis]! + positions[3 * 16958 + axis]!) / 2
    const sight = {
      name: 'portrait',
      face,
      azimuth: camera.azimuth,
      weight: 1,
      points: attach(seen.shot, seen.face, positions, headTriangles(h)),
    }
    const head = positions.slice(0, 3 * HEAD_VERTICES)
    ;({camera} = fitFace({center: [0, mid(1), mid(2) - 0.06], shape: () => head}, [], [sight], 0))
    seen = await closeUp(h, camera)
  }
  if (!seen.face)
    throw new InvalidInput({reason: "The character's own face is hidden.", hint: 'Take off what covers it.'})
  return {shot: seen.shot, face: seen.face, camera}
}

/** Where a picture of this face was taken from, judged by the character's face as it is now. */
export async function cameraFor(h: EngineApi, face: Face): Promise<Camera> {
  const {azimuth, elevation = 0, distance} = (await sameView(h, face)).camera
  return {azimuth, elevation, distance}
}

/** The complexion that these portraits show, or null when none of them shows enough skin. */
export async function skinOf(
  h: EngineApi,
  people: ReadonlyArray<Person & {readonly face: Face}>,
): Promise<PhotoPlanes | null> {
  const {body, model} = character(h)
  const mesh: HeadMesh = {
    rest: body.anchor,
    triangles: headTriangles(h),
    vertices: HEAD_VERTICES,
  }
  const sharpest = Math.max(...people.map(p => faceLength(p.face)))
  const parts: {planes: PhotoPlanes; share: number}[] = []
  for (const {pixels, face} of people) {
    const {shot, face: drawn} = await sameView(h, face)
    const planes = readComplexion(
      {
        pixels,
        face,
        drawn,
        projected: project(
          model.positions,
          shot.orbit,
          shot.placement,
          new Float32Array(3 * HEAD_VERTICES),
          HEAD_VERTICES,
        ),
        facing: facingOf(model.positions, mesh, cameraPosition(shot.orbit)),
      },
      mesh,
    )
    if (planes) parts.push({planes, share: faceLength(face) / sharpest})
  }
  return parts.length ? together(parts) : null
}
