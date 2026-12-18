// Plain geometry shapes shared by body, head, clothing, hair, motion and export: packed typed
// arrays and the small records built from them. Nothing here is a three.js class (see
// three-ext.ts for those). Every alias names what its array holds, in the units the engine
// uses: metres in solved frames, centimetres in the native Creator archive, Y up, +Z forward.

/** Any read-only list of numbers. Upstream passes `number[]`, `Float32Array` and `Float64Array` interchangeably to readers. */
export type NumericArray = ArrayLike<number>

/** Every typed array the engine allocates or decodes (see `epic/archive.ts` `types`). */
export type TypedArray =
  | Float32Array
  | Float64Array
  | Int8Array
  | Int16Array
  | Int32Array
  | Uint8Array
  | Uint8ClampedArray
  | Uint16Array
  | Uint32Array

/** Packed XYZ triples (`positions`, `normals`, `joints`, `restPositions`, …). */
export type Vec3Buffer = Float32Array
/** Packed XYZW quaternions, one per joint (`rotations`, `restRotations`, `jointRotation`). */
export type QuatBuffer = Float32Array
/** Packed UV pairs. */
export type UVBuffer = Float32Array
/** Per-vertex scalar weights in [0, 1] (region masks, contact weights). */
export type WeightBuffer = Float32Array
/** Triangle vertex indices, three per face. Body and head tables are `Uint32Array`; three.js index attributes may also be 16-bit. */
export type IndexArray = Uint32Array | Uint16Array
/** Welded triangle list of the body (`epic/archive.ts` `triangles`, `body/index.ts` welded indices). */
export type TriangleList = Uint32Array

/** A point or direction as saved in JSON (viewpoints, keypoints, garment anchors). */
export type Vec3 = [x: number, y: number, z: number]
export type Vec2 = [x: number, y: number]
export type Quat = [x: number, y: number, z: number, w: number]
/** A column-major 4×4 matrix as `Matrix4.elements` returns it (`headProjection`, `attachmentTransform`). */
export type Mat4Elements = number[]

/** `[low, high]` along one axis (`math/mesh.ts` `extent`, `body/index.ts` `bounds`). */
export type Extent = [low: number, high: number]

/** Vertex adjacency from `math/mesh.ts` `topology`: two neighbours per incident face, in winding order. */
export interface Topology {
  readonly offsets: Uint32Array
  readonly neighbors: Uint32Array
}

/**
 * Variable-length skin weights in CSR layout: the influences of vertex `i` are
 * `offsets[i] .. offsets[i + 1]`. Produced by the archive (`offsets`, `jointIds`, `weights`),
 * `posing/skin.ts` `skinForShape` and `presets/epic.ts` `copySkin`; read by the poser, rig export
 * and every garment binder.
 */
export interface SparseSkin {
  readonly offsets: Uint32Array
  readonly jointIds: Uint16Array
  readonly weights: Float32Array
}

/** Four fixed influences per render vertex (`math/mesh.ts` `applySkin4`, `body/index.ts` `createBody`). */
export interface Skin4 {
  readonly skinIndices: Uint16Array
  readonly skinWeights: Float32Array
}

/** A draw range of an indexed geometry, as three.js `BufferGeometry.groups` holds it. */
export interface GeometryGroup {
  start: number
  count: number
  materialIndex?: number
}

/**
 * The attributes the garment preview patcher receives (`clothing/preview-geometry.ts` posts it to
 * `preview-patches-worker`). Arrays are typed-array views of three.js attributes.
 */
export interface MeshAttributes {
  positions: Float32Array
  normals: Float32Array
  indices: IndexArray
  groups: GeometryGroup[]
  uv: Float32Array | undefined
}
