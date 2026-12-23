// Reads a written game GLB back and checks what an engine importer relies on: skin weights, the
// skeleton and its bind pose, textures, indices, and the size and orientation of the character.
import type {GameBoneNames, GameProblem, GameSummary} from '@exhuman/contracts'

interface Accessor {
  bufferView?: number
  byteOffset?: number
  componentType: number
  normalized?: boolean
  count: number
  type: string
  sparse?: {
    count: number
    indices: {bufferView: number; byteOffset?: number; componentType: number}
    values: {bufferView: number; byteOffset?: number}
  }
}
interface Node {
  name?: string
  children?: number[]
  mesh?: number
  skin?: number
  extras?: {exhuman?: {lift?: number; hiddenSkin?: number}}
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
}
interface Primitive {
  attributes: Record<string, number>
  indices?: number
  material?: number
  targets?: Record<string, number>[]
}
interface TextureInfo {
  index: number
  texCoord?: number
  extensions?: {KHR_texture_transform?: {texCoord?: number}}
}
interface Material {
  name?: string
  alphaMode?: string
  [key: string]: unknown
}
interface Gltf {
  extensionsUsed?: string[]
  scene?: number
  scenes?: {nodes?: number[]}[]
  nodes?: Node[]
  meshes?: {name?: string; primitives: Primitive[]; extras?: {targetNames?: string[]}}[]
  skins?: {joints: number[]; inverseBindMatrices?: number}[]
  materials?: Material[]
  textures?: {source?: number}[]
  images?: {name?: string; bufferView?: number; uri?: string}[]
  accessors?: Accessor[]
  bufferViews?: {byteOffset?: number; byteLength: number; byteStride?: number}[]
}

export interface GameExpectation {
  readonly bones: GameBoneNames
  readonly twistBones: boolean
  readonly expressions: boolean
  readonly resolution: number
}

export interface GameReport {
  readonly height: number
  readonly lift: number
  readonly hiddenSkin: number
  readonly expressions: string[]
  readonly materials: GameSummary['materials']
  readonly extensions: string[]
  readonly counts: {
    triangles: number
    vertices: number
    bones: number
    meshes: number
    materials: number
    textures: number
    textureBytes: number
  }
  readonly problems: Omit<GameProblem, 'level'>[]
}

type Vec = [number, number, number]
/** Column-major 4×4, as glTF stores it. */
type Matrix = number[]

const HUMANOID_BONES = 52
const TWIST_BONES = 8

const LANDMARKS: Record<GameBoneNames, {hips: string; head: string; left: string; right: string; toes: string}> = {
  mixamo: {
    hips: 'mixamorigHips',
    head: 'mixamorigHead',
    left: 'mixamorigLeftHand',
    right: 'mixamorigRightHand',
    toes: 'mixamorigLeftToeBase',
  },
  'mixamo-colon': {
    hips: 'mixamorig:Hips',
    head: 'mixamorig:Head',
    left: 'mixamorig:LeftHand',
    right: 'mixamorig:RightHand',
    toes: 'mixamorig:LeftToeBase',
  },
  godot: {hips: 'Hips', head: 'Head', left: 'LeftHand', right: 'RightHand', toes: 'LeftToes'},
  ue5: {hips: 'pelvis', head: 'head', left: 'hand_l', right: 'hand_r', toes: 'ball_l'},
}

const COMPONENTS: Record<string, number> = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16}
const READERS: Record<number, {size: number; max: number; read: (view: DataView, at: number) => number}> = {
  5120: {size: 1, max: 127, read: (view, at) => view.getInt8(at)},
  5121: {size: 1, max: 255, read: (view, at) => view.getUint8(at)},
  5122: {size: 2, max: 32767, read: (view, at) => view.getInt16(at, true)},
  5123: {size: 2, max: 65535, read: (view, at) => view.getUint16(at, true)},
  5125: {size: 4, max: 1, read: (view, at) => view.getUint32(at, true)},
  5126: {size: 4, max: 1, read: (view, at) => view.getFloat32(at, true)},
}

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function multiply(a: Matrix, b: Matrix): Matrix {
  const out = Array.from({length: 16}, () => 0)
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[4 * c + r]! += a[4 * k + r]! * b[4 * c + k]!
  return out
}

function localMatrix({matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1]}: Node): Matrix {
  if (matrix) return matrix
  const [x = 0, y = 0, z = 0, w = 1] = rotation
  const [sx = 1, sy = 1, sz = 1] = scale
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    translation[0] ?? 0,
    translation[1] ?? 0,
    translation[2] ?? 0,
    1,
  ]
}

/** Pixel size of a PNG or JPEG, or undefined when the bytes are neither. */
function imageSize(bytes: Uint8Array): {width: number; height: number} | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47)
    return {width: view.getUint32(16), height: view.getUint32(20)}
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return undefined
  for (let at = 2; at + 9 < bytes.length;) {
    const marker = view.getUint16(at)
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker))
      return {width: view.getUint16(at + 7), height: view.getUint16(at + 5)}
    at += 2 + view.getUint16(at + 2)
  }
  return undefined
}

/** Every texture a material uses, by slot name. */
function textureSlots(material: Material): [slot: string, info: TextureInfo][] {
  const found: [string, TextureInfo][] = []
  const visit = (value: unknown) => {
    if (typeof value !== 'object' || value === null) return
    for (const [key, child] of Object.entries(value)) {
      if (key.endsWith('Texture') && typeof (child as TextureInfo | null)?.index === 'number')
        found.push([key.slice(0, -'Texture'.length), child as TextureInfo])
      else visit(child)
    }
  }
  visit(material)
  return found
}

function split(data: Uint8Array): {json: Gltf; bin: Uint8Array} {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const jsonLength = view.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLength))) as Gltf
  const at = 20 + jsonLength
  return {json, bin: data.subarray(at + 8, at + 8 + (at + 8 <= data.byteLength ? view.getUint32(at, true) : 0))}
}

/** What a game GLB holds, and everything in it an engine would import wrongly. */
export function checkGameGlb(data: Uint8Array, expected: GameExpectation): GameReport {
  const {json, bin} = split(data)
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  const problems = new Map<string, Omit<GameProblem, 'level'>>()
  const report = (severity: GameProblem['severity'], code: string, message: string) => {
    if (!problems.has(code + message)) problems.set(code + message, {severity, code, message})
  }
  const error = (code: string, message: string) => report('error', code, message)

  const strided = (index: number | undefined, offset = 0, componentType: number, size: number, count: number) => {
    const buffer = index === undefined ? undefined : json.bufferViews?.[index]
    const reader = READERS[componentType]
    if (!buffer || !reader) return undefined
    const stride = buffer.byteStride ?? reader.size * size
    const start = (buffer.byteOffset ?? 0) + offset
    if (count && start + stride * (count - 1) + reader.size * size > bin.byteLength) return undefined
    return {reader, stride, start}
  }
  const cache = new Map<number, Float64Array | undefined>()
  const load = (index: number): Float64Array | undefined => {
    const accessor = json.accessors?.[index]
    const size = accessor && COMPONENTS[accessor.type]
    if (!accessor || !size) return undefined
    const {componentType, count, normalized, sparse} = accessor
    const out = new Float64Array(count * size)
    const fill = (from: ReturnType<typeof strided>, rows: number, row: (i: number) => number) => {
      if (!from) return false
      const {reader, stride, start} = from
      const scale = normalized ? 1 / reader.max : 1
      for (let i = 0; i < rows; i++)
        for (let k = 0; k < size; k++)
          out[row(i) * size + k] = reader.read(view, start + i * stride + k * reader.size) * scale
      return true
    }
    if (
      accessor.bufferView !== undefined &&
      !fill(strided(accessor.bufferView, accessor.byteOffset, componentType, size, count), count, i => i)
    )
      return undefined
    if (sparse) {
      const {indices, values} = sparse
      const at = strided(indices.bufferView, indices.byteOffset, indices.componentType, 1, sparse.count)
      const from = strided(values.bufferView, values.byteOffset, componentType, size, sparse.count)
      if (!at || !fill(from, sparse.count, i => at.reader.read(view, at.start + i * at.stride))) return undefined
    }
    return out
  }
  const accessor = (index: number) => {
    if (!cache.has(index)) cache.set(index, load(index))
    return cache.get(index)
  }

  // Skeleton
  const nodes = json.nodes ?? []
  const world: Matrix[] = []
  const place = (id: number, parent: Matrix) => {
    const node = nodes[id]
    if (!node || world[id]) return
    world[id] = multiply(parent, localMatrix(node))
    for (const child of node.children ?? []) place(child, world[id])
  }
  for (const id of json.scenes?.[json.scene ?? 0]?.nodes ?? []) place(id, IDENTITY)

  const bones = new Set((json.skins ?? []).flatMap(skin => skin.joints))
  const wanted = HUMANOID_BONES + (expected.twistBones ? TWIST_BONES : 0)
  if (!bones.size) error('no_skeleton', 'The file has no skeleton.')
  for (const {joints} of json.skins ?? [])
    if (joints.length !== wanted || bones.size !== wanted)
      error('bone_count', `The skeleton has ${bones.size} bones instead of ${wanted}.`)
  const named = new Map([...bones].map(id => [nodes[id]?.name ?? '', id]))
  if (named.size !== bones.size || named.has('')) error('bone_names', 'Some bones have no name or share one.')
  for (const {joints, inverseBindMatrices} of json.skins ?? []) {
    const inverse = inverseBindMatrices === undefined ? undefined : accessor(inverseBindMatrices)
    if (!inverse || inverse.length !== joints.length * 16) {
      error('bind_pose', 'A skin has no inverse bind matrix for some of its bones.')
      continue
    }
    for (const [i, joint] of joints.entries()) {
      const rest = world[joint]
      const product = rest && multiply(rest, Array.from(inverse.subarray(i * 16, i * 16 + 16)))
      if (!product || product.some((v, k) => !(Math.abs(v - IDENTITY[k]!) < 1e-3))) {
        error('bind_pose', `Bone ${nodes[joint]?.name ?? joint} does not rest in its bind pose.`)
        break
      }
    }
  }

  // Meshes
  const low: Vec = [Infinity, Infinity, Infinity]
  const high: Vec = [-Infinity, -Infinity, -Infinity]
  const expressions = new Set<string>()
  let triangles = 0
  let vertices = 0
  const counted = new Set<number>()
  for (const node of nodes) {
    const mesh = node.mesh === undefined ? undefined : json.meshes?.[node.mesh]
    if (!mesh) continue
    const name = mesh.name ?? node.name ?? 'A mesh'
    const joints = node.skin === undefined ? undefined : json.skins?.[node.skin]?.joints
    if (!joints) error('unskinned_mesh', `${name} is not bound to the skeleton.`)
    for (const target of mesh.extras?.targetNames ?? []) expressions.add(target)
    for (const {attributes, indices, material, targets} of mesh.primitives) {
      const position = attributes.POSITION === undefined ? undefined : accessor(attributes.POSITION)
      if (!position?.length) {
        error('no_positions', `${name} has no readable vertex positions.`)
        continue
      }
      const count = position.length / 3
      if (!counted.has(attributes.POSITION!)) vertices += count
      counted.add(attributes.POSITION!)
      for (let i = 0; i < position.length; i++) {
        const value = position[i]!
        if (!Number.isFinite(value)) {
          error('bad_positions', `${name} has vertex positions that are not numbers.`)
          break
        }
        const axis = (i % 3) as 0 | 1 | 2
        low[axis] = Math.min(low[axis], value)
        high[axis] = Math.max(high[axis], value)
      }
      const order = indices === undefined ? undefined : accessor(indices)
      triangles += (order?.length ?? count) / 3
      if (indices !== undefined && (!order || order.some(i => i >= count)))
        error('bad_indices', `${name} has triangles that point past its vertices.`)
      for (const [key, id] of (targets ?? []).flatMap(target => Object.entries(target))) {
        const delta = accessor(id)
        if (delta?.length !== position.length || !delta.every(Number.isFinite))
          error('bad_blendshape', `${name} has a blendshape with unreadable ${key} data.`)
      }

      const ids = attributes.JOINTS_0 === undefined ? undefined : accessor(attributes.JOINTS_0)
      const weights = attributes.WEIGHTS_0 === undefined ? undefined : accessor(attributes.WEIGHTS_0)
      if (joints && (ids?.length !== count * 4 || weights?.length !== count * 4))
        error('no_weights', `${name} has no skin weights.`)
      else if (joints && ids && weights) {
        let loose = 0
        for (let i = 0; i < weights.length; i += 4) {
          let sum = 0
          for (let k = i; k < i + 4; k++) sum += weights[k]! >= 0 && ids[k]! < joints.length ? weights[k]! : NaN
          if (!(Math.abs(sum - 1) < 1e-3)) loose++
        }
        if (loose)
          error('weights', `${name} has ${loose} vertices whose skin weights are invalid or do not add up to 1.`)
      }
      for (const [slot, info] of textureSlots(json.materials?.[material ?? -1] ?? {})) {
        const set = info.extensions?.KHR_texture_transform?.texCoord ?? info.texCoord ?? 0
        if (attributes[`TEXCOORD_${set}`] === undefined)
          error('no_uvs', `${name} has a ${slot} texture but no texture coordinates.`)
      }
    }
  }
  if (!triangles) error('empty', 'The file has no triangles.')

  // Textures
  let textureBytes = 0
  const sizes = (json.images ?? []).map(({bufferView, name}, i) => {
    const buffer = bufferView === undefined ? undefined : json.bufferViews?.[bufferView]
    const start = buffer?.byteOffset ?? 0
    const size = buffer && imageSize(bin.subarray(start, start + buffer.byteLength))
    textureBytes += buffer?.byteLength ?? 0
    if (!size?.width || !size.height)
      error('missing_texture', `Texture ${name ?? i} has no readable image in the file.`)
    // The skin atlas holds the head and the body side by side.
    else if (size.height > expected.resolution || size.width > 2 * expected.resolution)
      report(
        'warning',
        'texture_size',
        `Texture ${name ?? i} is ${size.width}×${size.height}, above the ${expected.resolution} asked for.`,
      )
    return size && `${size.width}x${size.height}`
  })
  const materials = (json.materials ?? []).map((material, i) => {
    const name = material.name || `Material ${i}`
    const textures: Record<string, string> = {}
    for (const [slot, {index}] of textureSlots(material)) {
      const source = json.textures?.[index]?.source
      const size = source === undefined ? undefined : sizes[source]
      if (size) textures[slot] = size
      else error('missing_texture', `Material ${name} points to a ${slot} texture that is not in the file.`)
    }
    return {name, alpha: material.alphaMode ?? 'OPAQUE', textures}
  })

  // Size and orientation, against the landmark bones
  const [width, height, depth] = [0, 1, 2].map(i => high[i]! - low[i]!) as Vec
  if (!(height > 0.4 && height < 3))
    error('height', `The character is ${height.toFixed(2)} units tall. In metres it should be between 0.4 and 3.`)
  else if (!(height > width && height > depth)) error('up_axis', 'The character is not standing along +Y.')
  if (Math.abs(low[1]) > 0.02)
    report('warning', 'ground', `The lowest point is at ${low[1].toFixed(2)} m instead of the ground at 0.`)
  const marks = LANDMARKS[expected.bones]
  const at = (name: string): Vec | undefined => {
    const matrix = world[named.get(name) ?? -1]
    return matrix && [matrix[12]!, matrix[13]!, matrix[14]!]
  }
  const [hips, head, left, right, toes] = [marks.hips, marks.head, marks.left, marks.right, marks.toes].map(at)
  if (!hips || !head || !left || !right || !toes)
    error('bone_names', `The skeleton does not carry the ${expected.bones} names.`)
  else {
    if (!(head[1] > hips[1] + 0.1 * height)) error('up_axis', 'The head bone is not above the hips along +Y.')
    if (!(left[0] > right[0])) error('forward', 'The left hand is not on +X, so the character does not face +Z.')
    if (!(toes[2] > hips[2])) error('forward', 'The toes do not point to +Z.')
    if ([hips, head, left, right].some(p => p.some((v, i) => v < low[i]! - 0.1 || v > high[i]! + 0.1)))
      error('scale', 'The skeleton and the mesh do not share one size.')
  }
  if (expected.expressions && !expressions.size) error('no_expressions', 'The face has no blendshapes.')

  const made = nodes.find(({extras}) => extras?.exhuman)?.extras?.exhuman
  return {
    lift: Math.round((made?.lift ?? 0) * 10000) / 10000,
    hiddenSkin: made?.hiddenSkin ?? 0,
    height: Math.round(height * 1000) / 1000,
    expressions: [...expressions],
    materials,
    extensions: json.extensionsUsed ?? [],
    counts: {
      triangles,
      vertices,
      bones: bones.size,
      meshes: json.meshes?.length ?? 0,
      materials: json.materials?.length ?? 0,
      textures: json.images?.length ?? 0,
      textureBytes,
    },
    problems: [...problems.values()],
  }
}
