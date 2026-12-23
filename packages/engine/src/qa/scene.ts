// Reads what is drawn now: the posed skin, the garments, the hair and the eyes, as plain meshes.
import {Vector3, type Material, type Matrix4, type Mesh, type Object3D} from 'three'
import {surfaceFamily, templates} from '../clothing/definitions.ts'
import type {EngineApi} from '../host/page-api.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {EditorState} from '../types/state.ts'
import {at, treeOf, vertexAreas, type Shaded, type Surface, type Vec3} from './mesh.ts'
import {skinRegions, trianglesOf, type Part, type Region} from './regions.ts'

export interface Skin extends Shaded {
  readonly areas: ArrayLike<number>
  readonly regions: readonly Region[]
  /** The region of each vertex, as an index into `regions`. */
  readonly region: ArrayLike<number>
}

/** A panel of a garment: the faces that carry one region of `clothing.list`. */
export interface Panel {
  readonly name: string
  readonly start: number
  readonly end: number
}

export interface Worn extends Shaded {
  readonly name: string
  /** What an exh call names it by: the preset, or the id when two garments share it. */
  readonly ref: string
  readonly type: string
  readonly slot: string | undefined
  readonly jewelry: boolean
  readonly panels: readonly Panel[]
  /** The value of `ease`, when this garment has one. */
  readonly ease: number | undefined
}

export interface Lips {
  readonly upper: Uint32Array
  readonly lower: Uint32Array
}

export interface Drawn {
  readonly skin: Skin
  /** The skin without arms and feet: what a hand can end up in. */
  readonly core: Surface
  readonly wrists: readonly Vec3[]
  /** The outermost garment first, as in the outfit. */
  readonly worn: readonly Worn[]
  /** A sample of the strands, each with the same number of points from its root to its tip. */
  readonly hair: {readonly positions: ArrayLike<number>; readonly points: number} | null
  readonly eyes: readonly (Shaded & {readonly side: 'left' | 'right'})[]
  readonly lashes: ArrayLike<number> | null
  readonly lips: Lips | null
  readonly floor: number
  readonly pose: {
    readonly name: string
    readonly amount: number
    /** Degrees on top of the pose, by joint. */
    readonly angles: EditorState['angles']
  }
}

const kept = new WeakMap<ArrayLike<number>, WeakMap<Float32Array, Surface>>()

/** The surface over these positions. Kept, because building its search tree takes longer than every query. */
function surfaceOf(positions: Float32Array, indices: ArrayLike<number>): Surface {
  let byPositions = kept.get(indices)
  if (!byPositions) kept.set(indices, (byPositions = new WeakMap()))
  let surface = byPositions.get(positions)
  if (surface) treeOf(surface).refit()
  else byPositions.set(positions, (surface = {positions, indices}))
  return surface
}

function moved(values: ArrayLike<number>, matrix: Matrix4, turn = false): Float32Array {
  const out = new Float32Array(values.length),
    point = new Vector3()
  for (let i = 0; i < out.length; i += 3) {
    point.set(values[i]!, values[i + 1]!, values[i + 2]!)
    if (turn) point.transformDirection(matrix)
    else point.applyMatrix4(matrix)
    point.toArray(out, i)
  }
  return out
}

const unmoved = ({elements: e}: Matrix4): boolean => e.every((value, i) => value === (i % 5 ? 0 : 1))

function shaded({geometry, matrixWorld}: Mesh): Shaded | null {
  const position = geometry.attributes.position?.array,
    normal = geometry.attributes.normal?.array
  if (!(position instanceof Float32Array) || !normal || !geometry.index) return null
  const still = unmoved(matrixWorld)
  return {
    surface: surfaceOf(still ? position : moved(position, matrixWorld), geometry.index.array),
    normals: still ? normal : moved(normal, matrixWorld, true),
  }
}

function meshesIn(group: Object3D): Mesh[] {
  const list: Mesh[] = []
  group.traverseVisible(object => {
    if ((object as Mesh).isMesh) list.push(object as Mesh)
  })
  return list
}

function readWorn({ctx}: EngineApi): Worn[] {
  if (ctx.s.look.clothing === false) return []
  const items = ctx.s.wardrobe?.items ?? []
  const order = (id: string) => items.findIndex(item => item.id === id)
  const instances = [...ctx.clothing.instances()].sort((a, b) => order(a.item.id) - order(b.item.id))
  return instances.flatMap(({item, instance}) => {
    const preset = item.preset ?? item.type,
      ease = item.regions.whole?.fit?.ease
    return meshesIn(instance.group).flatMap(mesh => {
      const surface = shaded(mesh)
      if (!surface) return []
      const materials: Material[] = [mesh.material].flat()
      return {
        ...surface,
        name: item.name ?? item.type,
        ref: items.filter(other => (other.preset ?? other.type) === preset).length > 1 ? item.id : preset,
        type: item.type,
        slot: templates[item.type]?.slot,
        jewelry: surfaceFamily(item) === 'jewelry',
        panels: mesh.geometry.groups.map(({start, count, materialIndex = 0}) => ({
          name: materials[materialIndex]?.name ?? '',
          start,
          end: start + count,
        })),
        ease: typeof ease === 'number' ? ease : undefined,
      }
    })
  })
}

const STRANDS = 900

function readHair({stage}: EngineApi['ctx']): Drawn['hair'] {
  const {studio, portrait} = stage.figure
  const fibers = studio?.root.visible ? studio.view?.fibers : undefined
  if (!fibers || !portrait) return null
  const count = fibers.ids.length,
    size = fibers.out.length / count,
    step = Math.max(1, Math.floor(count / STRANDS)),
    sample = new Float32Array(Math.ceil(count / step) * size)
  for (let strand = 0, k = 0; strand < count; strand += step, k += size)
    sample.set(fibers.out.subarray(strand * size, (strand + 1) * size), k)
  return {positions: moved(sample, portrait.group.matrixWorld), points: size / 3}
}

/** Points of the lips' own mesh, which every character shares: see `head/landmarks.ts`. */
const UPPER_LIP = 2909,
  LOWER_LIP = 2879
const lipsOf = new WeakMap<object, Lips>()

/** How far each vertex near `from` is along the skin, so that the gap of the mouth separates the lips. */
export function alongSkin({positions: p, indices}: Surface, from: number, far: number): ReadonlyMap<number, number> {
  const near = new Map<number, Set<number>>(),
    start = at(p, from)
  const close = (v: number) => Math.hypot(...at(p, v).map((x, k) => x - start[k]!)) < far
  for (let i = 0; i < indices.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = indices[i + k]!,
        b = indices[i + ((k + 1) % 3)]!
      if (!close(a) || !close(b)) continue
      for (const [u, v] of [
        [a, b],
        [b, a],
      ] as const)
        (near.get(u) ?? near.set(u, new Set()).get(u)!).add(v)
    }
  const distance = new Map([[from, 0]])
  // Relaxing to a standstill is quick on the few hundred vertices around a mouth.
  for (let open = new Set([from]); open.size;) {
    const next = new Set<number>()
    for (const u of open)
      for (const v of near.get(u) ?? []) {
        const [a, b] = [at(p, u), at(p, v)]
        const length = distance.get(u)! + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        if (length >= (distance.get(v) ?? far) - 1e-9) continue
        distance.set(v, length)
        next.add(v)
      }
    open = next
  }
  return distance
}

/** The corners of the mouth belong to both lips and always touch: leave them out. */
const CORNER = 0.004,
  LIP = 0.024

function readLips(body: EpicEngine, rest: Float32Array): Lips {
  let lips = lipsOf.get(body)
  if (lips) return lips
  const skin = {positions: rest, indices: body.triangles},
    upper = alongSkin(skin, UPPER_LIP, LIP),
    lower = alongSkin(skin, LOWER_LIP, LIP)
  const nearer = (own: ReadonlyMap<number, number>, other: ReadonlyMap<number, number>) =>
    trianglesOf(body.triangles, v => (own.get(v) ?? Infinity) < (other.get(v) ?? LIP) - CORNER)
  lips = {upper: nearer(upper, lower), lower: nearer(lower, upper)}
  lipsOf.set(body, lips)
  return lips
}

interface Areas extends ReturnType<typeof skinRegions> {
  readonly core: Uint32Array
}
const areasOf = new WeakMap<object, Areas>()

/** What a hand, a forearm or hair can end up in. */
const CORE: readonly Part[] = ['head', 'neck', 'chest', 'waist', 'hips', 'thigh', 'calf']

function readAreas({jointNames, triangles}: EpicEngine, {skin}: EpicFrame): Areas {
  let areas = areasOf.get(skin)
  if (!areas) {
    const {regions, ids} = skinRegions(jointNames, skin)
    const core = trianglesOf(triangles, v => CORE.includes(regions[ids[v]!]!.part))
    areasOf.set(skin, (areas = {regions, ids, core}))
  }
  return areas
}

export function readDrawn(h: EngineApi, body: EpicEngine, model: EpicFrame): Drawn {
  const {ctx} = h,
    {figure, floors} = ctx.stage
  figure.group.updateMatrixWorld(true)
  const {position, normal} = figure.geometry.attributes,
    positions = position!.array as Float32Array,
    surface = surfaceOf(positions, body.triangles),
    areas = readAreas(body, model)
  const portrait = figure.portrait ? meshesIn(figure.portrait.group) : [],
    lashes = portrait.find(({name}) => name === 'Articulated lashes')
  return {
    skin: {
      surface,
      normals: normal!.array,
      areas: vertexAreas(surface),
      regions: areas.regions,
      region: areas.ids,
    },
    core: surfaceOf(positions, areas.core),
    wrists: ['hand_l', 'hand_r'].map(name => at(model.joints, body.jointNames.indexOf(name))),
    worn: readWorn(h),
    hair: readHair(ctx),
    eyes: (['left', 'right'] as const).flatMap(side => {
      const eye = portrait.find(({name}) => name.toLowerCase() === side + ' eye'),
        mesh = eye && shaded(eye)
      return mesh ? {...mesh, side} : []
    }),
    lashes: lashes ? moved(lashes.geometry.attributes.position!.array, lashes.matrixWorld) : null,
    lips: readLips(body, model.restPositions),
    // The drawn plane lies a little lower, so that a sole does not flicker in it.
    pose: {name: ctx.s.pose, amount: ctx.s.amount, angles: ctx.s.angles},
    floor: (floors[0]?.position.y ?? -0.0015) + 0.0015,
  }
}

export const inParts =
  ({regions, region}: Skin, parts: readonly Part[]) =>
  (vertex: number): boolean =>
    parts.includes(regions[region[vertex]!]!.part)
