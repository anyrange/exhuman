// Names for places on the body, from the joint that moves the skin there.
import type {SparseSkin} from '../types/geometry.ts'

export const PARTS = [
  'head',
  'neck',
  'chest',
  'waist',
  'hips',
  'upper arm',
  'forearm',
  'hand',
  'thigh',
  'calf',
  'foot',
] as const
export type Part = (typeof PARTS)[number]

const byJoint: readonly (readonly [RegExp, Part])[] = [
  [/^(facial|head)/i, 'head'],
  [/^neck/, 'neck'],
  [/^(clavicle|spine_0[45])/, 'chest'],
  [/^spine/, 'waist'],
  [/^upperarm/, 'upper arm'],
  [/^lowerarm/, 'forearm'],
  [/^(hand|wrist|thumb|index|middle|ring|pinky)(_|$)/, 'hand'],
  [/^thigh/, 'thigh'],
  [/^calf/, 'calf'],
  [/^(foot|ball|\w*toe)(_|$)/, 'foot'],
]

export interface Region {
  readonly part: Part
  readonly side: 'left' | 'right' | null
}

export function regionOfJoint(joint: string): Region {
  const part = byJoint.find(([pattern]) => pattern.test(joint))?.[1] ?? 'hips'
  const side = /_l(_|$)/.test(joint) ? 'left' : /_r(_|$)/.test(joint) ? 'right' : null
  // The trunk has no sides: "left chest" would only split one finding in two.
  return {part, side: ['head', 'neck', 'chest', 'waist', 'hips'].includes(part) ? null : side}
}

export const regionName = ({part, side}: Region): string => (side ? `${side} ${part}` : part)

/** The region of every vertex of the skin, as an index into `regions`. */
export function skinRegions(
  jointNames: readonly string[],
  {offsets, jointIds, weights}: Pick<SparseSkin, 'offsets' | 'jointIds' | 'weights'>,
): {readonly regions: readonly Region[]; readonly ids: Uint8Array} {
  const regions: Region[] = [],
    known = new Map<string, number>()
  const ofJoint = jointNames.map(name => {
    const region = regionOfJoint(name),
      key = regionName(region)
    let id = known.get(key)
    if (id === undefined) {
      known.set(key, (id = regions.length))
      regions.push(region)
    }
    return id
  })
  const ids = new Uint8Array(offsets.length - 1)
  for (let v = 0; v < ids.length; v++) {
    let best = 0,
      joint = 0
    for (let k = offsets[v]!; k < offsets[v + 1]!; k++)
      if (weights[k]! > best) {
        best = weights[k]!
        joint = jointIds[k]!
      }
    ids[v] = ofJoint[joint]!
  }
  return {regions, ids}
}

/** The triangles whose corners all lie in the wanted parts. */
export function trianglesOf(indices: ArrayLike<number>, wanted: (vertex: number) => boolean): Uint32Array {
  const list: number[] = []
  for (let i = 0; i < indices.length; i += 3)
    if (wanted(indices[i]!) && wanted(indices[i + 1]!) && wanted(indices[i + 2]!))
      list.push(indices[i]!, indices[i + 1]!, indices[i + 2]!)
  return Uint32Array.from(list)
}
