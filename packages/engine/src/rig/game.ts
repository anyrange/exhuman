import type {GameBoneNames} from '@exhuman/contracts'
import * as T from 'three'
import type {RigAssembly} from '../types/rig.ts'

// The bind stays the fitted A-pose. A naming only identifies homologous joints for
// retargeting: the local bind frames belong to this character.
const mixamo: Record<string, string> = {
  pelvis: 'Hips',
  spine_01: 'Spine',
  spine_03: 'Spine1',
  spine_05: 'Spine2',
  neck_01: 'Neck',
  head: 'Head',
}
const godot: Record<string, string> = {
  pelvis: 'Hips',
  spine_01: 'Spine',
  spine_03: 'Chest',
  spine_05: 'UpperChest',
  neck_01: 'Neck',
  head: 'Head',
}
const limbs = [
  ['clavicle', 'Shoulder', 'Shoulder'],
  ['upperarm', 'Arm', 'UpperArm'],
  ['lowerarm', 'ForeArm', 'LowerArm'],
  ['hand', 'Hand', 'Hand'],
  ['thigh', 'UpLeg', 'UpperLeg'],
  ['calf', 'Leg', 'LowerLeg'],
  ['foot', 'Foot', 'Foot'],
  ['ball', 'ToeBase', 'Toes'],
] as const
const twistJoints = [
  ['upperarm_twist_01', 'ArmTwist', 'UpperArmTwist'],
  ['lowerarm_twist_01', 'ForeArmTwist', 'LowerArmTwist'],
  ['thigh_twist_01', 'UpLegTwist', 'UpperLegTwist'],
  ['calf_twist_01', 'LegTwist', 'LowerLegTwist'],
] as const
const mixamoTwists: Record<string, string> = {}
const godotTwists: Record<string, string> = {}

for (const [side, s] of [
  ['Left', 'l'],
  ['Right', 'r'],
] as const) {
  for (const [source, a, b] of limbs) {
    mixamo[source + '_' + s] = side + a
    godot[source + '_' + s] = side + b
  }
  for (const [source, a, b] of twistJoints) {
    mixamoTwists[source + '_' + s] = side + a
    godotTwists[source + '_' + s] = side + b
  }
  for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    const phalanges = digit === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']
    for (const [j, phalanx] of phalanges.entries()) {
      const key = digit.toLowerCase() + '_0' + (j + 1) + '_' + s
      mixamo[key] = side + 'Hand' + digit + (j + 1)
      godot[key] = side + (digit === 'Pinky' ? 'Little' : digit) + phalanx
    }
  }
}

const map = (names: Record<string, string>, write: (name: string, source: string) => string) =>
  Object.fromEntries(Object.entries(names).map(([source, name]) => [source, write(name, source)]))

interface BoneNaming {
  label: string
  names: Record<string, string>
  twists: Record<string, string>
}
/** Joint name → exported name, for the kept joints and the optional twist joints. */
export const boneNamings: Record<GameBoneNames, BoneNaming> = {
  // Mixamo's own FBX files separate the prefix with a colon. Three.js drops it from
  // animation paths, so the names without it are the default.
  mixamo: {
    label: 'Mixamo',
    names: map(mixamo, name => 'mixamorig' + name),
    twists: map(mixamoTwists, name => 'mixamorig' + name),
  },
  'mixamo-colon': {
    label: 'Mixamo (mixamorig: prefix)',
    names: map(mixamo, name => 'mixamorig:' + name),
    twists: map(mixamoTwists, name => 'mixamorig:' + name),
  },
  godot: {label: 'Godot Humanoid', names: godot, twists: godotTwists},
  ue5: {
    label: 'UE5 Mannequin',
    names: map(mixamo, (_, source) => source),
    twists: map(mixamoTwists, (_, source) => source),
  },
}

// Several helper joints can map to the same parent. Merge those weights
// and pad unused slots with zeroes as required by glTF.
export function remapSkin(geometry: T.BufferGeometry, palette: number[]): void {
  const {skinIndex, skinWeight} = geometry.attributes
  const ids = skinIndex.array,
    weights = skinWeight.array
  if (skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4) throw Error('Expected four skin influences per vertex.')
  for (let i = 0; i < ids.length; i += 4) {
    let end = i,
      total = 0
    for (let j = i; j < i + 4; j++) {
      const w = weights[j]
      if (w === 0) continue
      const id = palette[ids[j]]
      if (id == null || !(w > 0 && Number.isFinite(w))) throw Error('Invalid game skin influence.')
      let k = i
      while (k < end && ids[k] !== id) k++
      if (k === end) {
        ids[k] = id
        weights[k] = w
        end++
      } else weights[k] += w
    }
    // Read the merged float32 values back: the unrounded sum can leave a
    // row that collapsed onto one joint just above the glTF limit of 1.
    for (let k = i; k < end; k++) total += weights[k]
    if (!total) throw Error('Missing game skin influences.')
    for (let k = i; k < end; k++) weights[k] /= total
    for (let k = end; k < i + 4; k++) ids[k] = weights[k] = 0
  }
}

interface GameSkeleton {
  bones?: GameBoneNames
  twistBones?: boolean
}

/** The joints a game skeleton keeps, in the order it lists them. */
export function gameBones(
  bones: T.Bone[],
  {bones: naming = 'mixamo', twistBones = false}: GameSkeleton = {},
): T.Bone[] {
  const {names, twists} = boneNamings[naming]
  return bones.filter(({name}) => Object.hasOwn(names, name) || (twistBones && Object.hasOwn(twists, name)))
}

/**
 * Keep the humanoid joints and move every other influence to the nearest kept ancestor. Only the
 * temporary export scene changes. Its expression deltas are already fitted in neutral space.
 */
export function reduceGameRig(
  out: T.Object3D,
  {root, bones, skeleton}: Pick<RigAssembly, 'root' | 'bones' | 'skeleton'>,
  {bones: naming = 'mixamo', twistBones = false}: GameSkeleton = {},
): void {
  const {label, names, twists} = boneNamings[naming]
  const rename = twistBones ? {...names, ...twists} : names
  const kept = gameBones(bones, {bones: naming, twistBones})
  const found = new Set(kept.map(b => b.name))
  const missing = Object.keys(rename).filter(name => !found.has(name))
  if (missing.length || found.size !== kept.length)
    throw Error('Missing or duplicate joint in game skeleton. ' + missing.join(', '))
  const index = new Map<T.Object3D, number>(kept.map((bone, i) => [bone, i]))
  const hips = kept.find(b => b.name === 'pelvis')!
  function ancestor(bone: T.Object3D | null): T.Object3D | null {
    while ((bone as T.Bone | null)?.isBone && !index.has(bone!)) bone = bone!.parent
    return bone
  }
  const palette = bones.map(bone => index.get(ancestor(bone)!) ?? index.get(hips)!)
  const converted = new Set<T.BufferGeometry>()
  out.traverse(object => {
    const mesh = object as T.SkinnedMesh
    if (!mesh.isSkinnedMesh || converted.has(mesh.geometry)) return
    if (mesh.skeleton !== skeleton) throw Error('Unexpected second skeleton in game export.')
    remapSkin(mesh.geometry, palette)
    converted.add(mesh.geometry)
  })

  // attach preserves world transforms, including rigid jewelry and nails
  // that were attached to a removed finger helper or toe.
  for (const bone of kept) {
    const parent = ancestor(bone.parent)
    if (parent !== bone.parent) parent!.attach(bone)
    bone.name = rename[bone.name]
  }
  for (const [i, bone] of bones.entries())
    if (!index.has(bone))
      for (const child of bone.children.slice())
        if (!(child as T.Bone).isBone) kept[palette[i]].attach(child as T.Object3D)
  for (const bone of bones) if (!index.has(bone)) bone.removeFromParent()
  root.updateMatrixWorld(true)
  skeleton.bones = kept
  skeleton.boneInverses = []
  skeleton.init()
  Object.assign((out.userData.exhuman ??= {}), {
    preset: 'game',
    bones: naming,
    naming: label,
    up: 'Y',
    joints: kept.length,
    body: kept.length,
    face: 0,
    shared: 0,
    limitations: [
      'Retarget animation to the fitted A-pose',
      'Facial animation uses blendshapes only',
      'No independent Mouth Close pose',
      'No tongueRoll channel',
    ],
  })
}

/**
 * Skin the rigid parts (hair, nails, jewelry) fully to the bone they hang from. Engines import a
 * plain mesh under a bone as a separate static object, or drop it from the skeletal mesh.
 */
export function skinRigidParts(out: T.Object3D, skeleton: T.Skeleton): void {
  out.updateMatrixWorld(true)
  const rigid: T.Mesh[] = []
  out.traverse(object => {
    const mesh = object as T.Mesh
    if (mesh.isMesh && !(mesh as T.SkinnedMesh).isSkinnedMesh) rigid.push(mesh)
  })
  const toScene = new T.Matrix4().copy(out.matrixWorld).invert()
  for (const mesh of rigid) {
    const joint = skeleton.bones.indexOf(mesh.parent as T.Bone)
    if (joint < 0) continue
    const geometry = mesh.geometry.clone().applyMatrix4(toScene.clone().multiply(mesh.matrixWorld))
    const {count} = geometry.attributes.position
    const ids = new Uint16Array(count * 4),
      weights = new Float32Array(count * 4)
    for (let i = 0; i < count * 4; i += 4) {
      ids[i] = joint
      weights[i] = 1
    }
    geometry.setAttribute('skinIndex', new T.BufferAttribute(ids, 4))
    geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4))
    const skinned = new T.SkinnedMesh(geometry, mesh.material)
    skinned.name = mesh.name
    skinned.userData = mesh.userData
    skinned.renderOrder = mesh.renderOrder
    mesh.removeFromParent()
    out.add(skinned)
    skinned.bind(skeleton, new T.Matrix4())
  }
}
