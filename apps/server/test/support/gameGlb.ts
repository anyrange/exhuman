// A synthetic game GLB: a box with a humanoid skeleton around it, nothing from the character.
type Json = Record<string, unknown>

export interface SyntheticGame {
  readonly names?: Readonly<Record<'hips' | 'head' | 'left' | 'right' | 'toes', string>>
  readonly bones?: number
  /** Skin weights of every vertex. */
  readonly weights?: readonly [number, number, number, number]
  readonly texture?: {readonly width: number; readonly height: number}
  readonly scale?: number
  /** Lay the character down along Z. */
  readonly zUp?: boolean
  /** Height of the lowest point, in metres. */
  readonly ground?: number
  readonly triangles?: number
  /** Last changes to the document. */
  readonly edit?: (json: {nodes: Json[]; meshes: Json[]; images: Json[]; skins: Json[]}) => void
}

const GODOT = {hips: 'Hips', head: 'Head', left: 'LeftHand', right: 'RightHand', toes: 'LeftToes'}

export function gameGlb({
  names = GODOT,
  bones = 52,
  weights = [0.75, 0.25, 0, 0],
  texture = {width: 1024, height: 512},
  scale = 1,
  zUp = false,
  ground = 0,
  triangles = 12,
  edit,
}: SyntheticGame = {}): Uint8Array {
  const chunks: Uint8Array[] = []
  const bufferViews: Json[] = []
  const accessors: Json[] = []
  let size = 0
  const view = (bytes: Uint8Array) => {
    const padded = new Uint8Array((bytes.length + 3) & ~3)
    padded.set(bytes)
    chunks.push(padded)
    bufferViews.push({buffer: 0, byteOffset: size, byteLength: bytes.length})
    size += padded.length
    return bufferViews.length - 1
  }
  const accessor = (data: Float32Array | Uint16Array, type: string, width: number) => {
    const bufferView = view(new Uint8Array(data.buffer))
    const componentType = data instanceof Float32Array ? 5126 : 5123
    accessors.push({bufferView, componentType, count: data.length / width, type})
    return accessors.length - 1
  }
  const turn = ([x, y, z]: readonly [number, number, number]) =>
    [x, zUp ? -z : y, zUp ? y : z].map(v => v * scale) as [number, number, number]

  const corners = Array.from({length: 8}, (_, i) =>
    turn([i & 1 ? 0.7 : -0.7, i & 2 ? 1.8 : ground, i & 4 ? 0.2 : -0.2]),
  )
  const box = [
    0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7, 0, 2, 4, 2, 6, 4, 1, 5, 3, 3, 5, 7, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6,
  ]
  const places: [string, [number, number, number]][] = [
    [names.hips, turn([0, 1, 0])],
    [names.head, turn([0, 1.6, 0])],
    [names.left, turn([0.6, 1, 0])],
    [names.right, turn([-0.6, 1, 0])],
    [names.toes, turn([0.1, 0, 0.15])],
  ]
  while (places.length < bones) places.push([`Bone${places.length}`, turn([0, 1, 0])])

  const inverse = places.flatMap(([, [x, y, z]]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1])
  const png = new Uint8Array(32)
  const header = new DataView(png.buffer)
  header.setUint32(0, 0x89504e47)
  header.setUint32(16, texture.width)
  header.setUint32(20, texture.height)
  const attributes = {
    POSITION: accessor(new Float32Array(corners.flat()), 'VEC3', 3),
    TEXCOORD_0: accessor(new Float32Array(16), 'VEC2', 2),
    JOINTS_0: accessor(new Uint16Array(corners.flatMap(() => [0, 1, 0, 0])), 'VEC4', 4),
    WEIGHTS_0: accessor(new Float32Array(corners.flatMap(() => weights)), 'VEC4', 4),
  }
  const json = {
    asset: {version: '2.0'},
    scene: 0,
    scenes: [{nodes: [...places.keys(), bones]}],
    nodes: [
      ...places.map(([name, translation]): Json => ({name, translation})),
      {name: 'Fitted body', mesh: 0, skin: 0} as Json,
    ],
    meshes: [
      {
        name: 'Fitted body',
        primitives: [
          {
            attributes,
            indices: accessor(
              Uint16Array.from({length: triangles * 3}, (_, i) => box[i % box.length]!),
              'SCALAR',
              1,
            ),
            material: 0,
            targets: [{POSITION: accessor(new Float32Array(24), 'VEC3', 3)}],
          },
        ],
        extras: {targetNames: ['jawOpen']},
      } as Json,
    ],
    skins: [{joints: [...places.keys()], inverseBindMatrices: accessor(new Float32Array(inverse), 'MAT4', 16)} as Json],
    materials: [{name: 'Fitted body', pbrMetallicRoughness: {baseColorTexture: {index: 0}}}],
    textures: [{source: 0}],
    images: [{mimeType: 'image/png', bufferView: view(png)} as Json],
    accessors,
    bufferViews,
  }
  edit?.(json)

  const text = new TextEncoder().encode(JSON.stringify({...json, buffers: [{byteLength: size}]}))
  const jsonLength = (text.length + 3) & ~3
  const out = new Uint8Array(28 + jsonLength + size)
  const words = new DataView(out.buffer)
  words.setUint32(0, 0x46546c67, true)
  words.setUint32(4, 2, true)
  words.setUint32(8, out.length, true)
  words.setUint32(12, jsonLength, true)
  words.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(text, 20)
  words.setUint32(20 + jsonLength, size, true)
  words.setUint32(24 + jsonLength, 0x004e4942, true)
  let at = 28 + jsonLength
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}
