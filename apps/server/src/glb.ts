// Reads the structure of a binary glTF (GLB) without loading it: header, JSON
// chunk, and counts of meshes, skins, joints, materials, animations. Used to
// summarize `export glb` results and to validate exports in tests.

export interface GlbSummary {
  version: number
  bytes: number
  generator?: string
  nodes: number
  meshes: number
  primitives: number
  skins: number
  joints: number[]
  materials: number
  textures: number
  images: number
  animations: number
  morphTargets: number
  binBytes: number
  meshNames: string[]
}

export function inspectGlb(data: Uint8Array): GlbSummary {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67)
    throw new Error('Not a GLB file (missing "glTF" magic).')
  const version = view.getUint32(4, true)
  const length = view.getUint32(8, true)
  if (length !== data.byteLength)
    throw new Error(`GLB length field ${length} does not match file size ${data.byteLength}.`)
  const jsonLength = view.getUint32(12, true)
  if (view.getUint32(16, true) !== 0x4e4f534a) throw new Error('First GLB chunk is not JSON.')
  const json = JSON.parse(new TextDecoder().decode(data.subarray(20, 20 + jsonLength)))
  let binBytes = 0
  const next = 20 + jsonLength
  if (next + 8 <= data.byteLength && view.getUint32(next + 4, true) === 0x004e4942)
    binBytes = view.getUint32(next, true)
  const meshes = (json.meshes ?? []) as {name?: string; primitives?: {targets?: unknown[]}[]}[]
  return {
    version,
    bytes: data.byteLength,
    generator: json.asset?.generator,
    nodes: json.nodes?.length ?? 0,
    meshes: meshes.length,
    primitives: meshes.reduce((n, m) => n + (m.primitives?.length ?? 0), 0),
    skins: json.skins?.length ?? 0,
    joints: (json.skins ?? []).map((s: {joints?: unknown[]}) => s.joints?.length ?? 0),
    materials: json.materials?.length ?? 0,
    textures: json.textures?.length ?? 0,
    images: json.images?.length ?? 0,
    animations: json.animations?.length ?? 0,
    morphTargets: meshes.reduce((n, m) => n + Math.max(0, ...(m.primitives ?? []).map(p => p.targets?.length ?? 0)), 0),
    binBytes,
    meshNames: meshes.map(m => m.name ?? '').filter(Boolean),
  }
}
