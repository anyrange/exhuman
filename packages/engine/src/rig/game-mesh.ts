// The meshes of a game export: where they stand, which of them the expressions move, and how small
// their vertices are.
import * as T from 'three'

/** Expression changes below this, in metres and in length of the normal, cannot be seen. */
const still = 0.00002,
  stillNormal = 0.004

const skinnedIn = (out: T.Object3D): T.SkinnedMesh[] => {
  const found: T.SkinnedMesh[] = []
  out.traverse(object => {
    if ((object as T.SkinnedMesh).isSkinnedMesh) found.push(object as T.SkinnedMesh)
  })
  return found
}

/**
 * Raise or lower the character until the lowest point of `feet` stands at zero, bind pose included.
 * Every mesh must be skinned to `skeleton` in scene space. Answers how far it moved, in metres.
 */
export function standOnGround(out: T.Object3D, skeleton: T.Skeleton, feet: T.BufferGeometry[]): number {
  let low = Infinity
  for (const {index, attributes} of feet)
    for (let i = 0; i < (index?.count ?? attributes.position.count); i++)
      low = Math.min(low, attributes.position.getY(index ? index.getX(i) : i))
  if (!Number.isFinite(low) || Math.abs(low) < 1e-6) return 0
  const bones = new Set<T.Object3D>(skeleton.bones)
  for (const bone of skeleton.bones) if (!bones.has(bone.parent!)) bone.position.y -= low
  out.updateMatrixWorld(true)
  skeleton.calculateInverses()
  for (const geometry of new Set(skinnedIn(out).map(mesh => mesh.geometry))) geometry.translate(0, -low, 0)
  return -low
}

/** Drop the expression changes nobody can see, so that dormant vertices are exactly at rest. */
export function quietExpressions(out: T.Object3D): void {
  const done = new Set<T.BufferAttribute>()
  for (const {geometry} of skinnedIn(out))
    for (const [name, limit] of [
      ['position', still],
      ['normal', stillNormal],
    ] as const)
      for (const attribute of (geometry.morphAttributes[name] ?? []) as T.BufferAttribute[]) {
        if (done.has(attribute)) continue
        done.add(attribute)
        const {array} = attribute
        for (let i = 0; i < array.length; i += 3)
          if (Math.hypot(array[i], array[i + 1], array[i + 2]) < limit) array.fill(0, i, i + 3)
      }
}

/** One geometry of some of the triangles, with only their vertices and only the named expressions. */
function part(source: T.BufferGeometry, triangles: number[], expressions: number[]): T.BufferGeometry {
  const map = new Int32Array(source.attributes.position.count).fill(-1),
    order: number[] = []
  const index = triangles.map(v => {
    if (map[v] < 0) map[v] = order.push(v) - 1
    return map[v]
  })
  const pick = ({array, itemSize, normalized, name}: T.BufferAttribute) => {
    const data = new (array.constructor as new (n: number) => T.TypedArray)(order.length * itemSize)
    for (const [to, from] of order.entries())
      for (let k = 0; k < itemSize; k++) data[to * itemSize + k] = array[from * itemSize + k]
    return Object.assign(new T.BufferAttribute(data, itemSize, normalized), {name})
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(order.length > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1))
  for (const [name, attribute] of Object.entries(source.attributes))
    geometry.setAttribute(name, pick(attribute as T.BufferAttribute))
  if (expressions.length) {
    for (const [name, list] of Object.entries(source.morphAttributes))
      geometry.morphAttributes[name as 'position'] = expressions.map(i => pick(list[i] as T.BufferAttribute))
    geometry.morphTargetsRelative = true
  }
  return geometry
}

/**
 * Keep expressions only where they move something: a mesh loses those that leave it still, and the part
 * of the mesh called `skin` that no expression moves becomes a mesh without any. Answers the undo.
 */
export function splitExpressions(out: T.Object3D, skin: string): () => void {
  const undo: (() => void)[] = []
  for (const mesh of skinnedIn(out)) {
    const {geometry} = mesh
    const targets = geometry.morphAttributes.position
    if (!targets?.length || !geometry.index || geometry.groups.length) continue
    const moves = new Uint8Array(geometry.attributes.position.count)
    const active = [...targets.keys()].filter(i => {
      let any = false
      for (const list of Object.values(geometry.morphAttributes)) {
        const {array} = list[i]
        for (let k = 0; k < array.length; k++) if (array[k]) any = !!(moves[Math.floor(k / 3)] = 1)
      }
      return any
    })
    const moving: number[] = [],
      resting: number[] = []
    const {index} = geometry
    for (let i = 0; i < index.count; i += 3) {
      const triangle = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      ;(triangle.some(v => moves[v]) ? moving : resting).push(...triangle)
    }
    // Only the skin has enough still triangles to be worth another draw call. Every level splits alike.
    const apart = mesh.name === skin && resting.length > 0 && moving.length > 0
    if (!apart && active.length === targets.length) continue
    const add = (triangles: number[], expressions: number[], name: string) => {
      const piece = new T.SkinnedMesh(part(geometry, triangles, expressions), mesh.material)
      piece.name = name
      piece.userData = mesh.userData
      piece.renderOrder = mesh.renderOrder
      mesh.parent!.add(piece)
      piece.bind(mesh.skeleton, mesh.bindMatrix)
      return piece
    }
    const {parent} = mesh
    const pieces = apart
      ? [add(resting, [], mesh.name), add(moving, active, mesh.name + ' face')]
      : [add([...moving, ...resting], active, mesh.name)]
    mesh.removeFromParent()
    undo.push(() => {
      for (const piece of pieces) {
        piece.removeFromParent()
        piece.geometry.dispose()
      }
      parent!.add(mesh)
    })
  }
  return () => {
    for (const step of undo.reverse()) step()
  }
}

/** Store skin weights as 16-bit and joints as 8-bit numbers, both of which every glTF reader knows. */
export function packSkin(out: T.Object3D): void {
  for (const {geometry} of skinnedIn(out)) {
    const {skinIndex, skinWeight} = geometry.attributes
    if (!(skinWeight.array instanceof Float32Array)) continue
    const weights = new Uint16Array(skinWeight.array.length)
    for (let i = 0; i < weights.length; i += 4) {
      let left = 65535,
        largest = i
      for (let k = i; k < i + 4; k++) {
        weights[k] = Math.round(skinWeight.array[k] * 65535)
        left -= weights[k]
        if (weights[k] > weights[largest]) largest = k
      }
      // The rounded weights still have to add up to one.
      weights[largest] += left
      for (let k = i; k < i + 4; k++) if (!weights[k]) skinIndex.array[k] = 0
    }
    geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4, true))
    if (skinIndex.array.every(joint => joint < 256))
      geometry.setAttribute('skinIndex', new T.BufferAttribute(Uint8Array.from(skinIndex.array), 4))
  }
}
