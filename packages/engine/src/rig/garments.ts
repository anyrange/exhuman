import type {BufferGeometry, Mesh, Object3D} from 'three'
import type {EpicArchive, EpicEngine} from '../types/engine.ts'
import type {BodyFrame} from '../types/frame.ts'
import type {EditorState, GarmentItem} from '../types/state.ts'
import type {GarmentOwner, GarmentReport, StockingBinder, StockingLayer, StockingShell} from '../types/B03.ts'
import {BufferAttribute} from 'three'
import {surfaceFamily, templates} from '../clothing/definitions.ts'
import {createFitted} from '../clothing/fitted.ts'

export function isFittedStocking(item: GarmentItem): boolean {
  return templates[item.type]?.coverage === 'fittedStockings' && surfaceFamily(item) === 'fitted'
}
export function visibleGarments(state: Pick<EditorState, 'look' | 'wardrobe'> | null | undefined): GarmentItem[] {
  return state?.look?.clothing === false ? [] : (state?.wardrobe?.items.filter(item => item.visible !== false) ?? [])
}

// The final four-weight palette may differ from the original DNA. Read it
// after fitting and reduction, collapsing the body's UV seam copies by ID.
export function stockingBinder(
  body: Pick<EpicArchive, 'anchor' | 'baseIndex'>,
  surface: BufferGeometry,
  jointCount: number,
): StockingBinder {
  const {skinIndex, skinWeight} = surface.attributes
  const row = new Int32Array(body.anchor.length / 3).fill(-1)
  if (
    !skinIndex ||
    !skinWeight ||
    skinIndex.itemSize !== 4 ||
    skinWeight.itemSize !== 4 ||
    skinIndex.count !== body.baseIndex.length ||
    skinWeight.count !== body.baseIndex.length
  )
    throw Error('Missing final body weights for the neutral stocking.')
  for (let i = 0; i < body.baseIndex.length; i++) row[body.baseIndex[i]] = 4 * i

  return (geometry: BufferGeometry, shell: StockingShell): void => {
    const {count, support, baseVertex} = shell
    if (!support || !count || baseVertex.length !== geometry.attributes.position.count)
      throw Error('The stocking requires an unrefined neutral shell.')
    const {primary, other, third, wB, wC, derived} = support
    const joints = new Uint16Array(baseVertex.length * 4),
      weights = new Float32Array(joints.length)
    const totals = new Map<number, number>()
    // Generated cuff intersections and edge midpoints can refer to earlier
    // intersections. Keep every joint until the final vertex is resolved.
    function accumulate(i: number, scale: number): void {
      const b = wB[i],
        c = wC[i]
      function add(id: number, factor: number): void {
        if (!Number.isFinite(factor) || factor < -1e-5) throw Error('Invalid stocking support weight.')
        if (factor <= 0) return
        if (derived[i]) {
          if (!(id < i)) throw Error('Invalid generated stocking vertex.')
          accumulate(id, scale * factor)
          return
        }
        const start = row[id]
        if (!(start >= 0)) throw Error('A stocking support is missing from the exported body.')
        let sum = 0
        for (let j = start; j < start + 4; j++) {
          const joint = skinIndex.array[j],
            w = skinWeight.array[j]
          if (w === 0) continue
          if (!(joint < jointCount) || !Number.isFinite(w) || w < 0) throw Error('Invalid body skin influence.')
          totals.set(joint, (totals.get(joint) ?? 0) + w * scale * factor)
          sum += w
        }
        if (!sum) throw Error('A stocking support has no body weights.')
      }
      add(primary[i], 1 - b - c)
      add(other[i], b)
      add(third[i], c)
    }
    for (let i = 0; i < count; i++) {
      totals.clear()
      accumulate(i, 1)
      const best = [...totals].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4)
      const sum = best.reduce((s, entry) => s + entry[1], 0)
      if (!(sum > 0)) throw Error('Missing neutral stocking influences.')
      for (let j = 0; j < best.length; j++) {
        joints[4 * i + j] = best[j][0]
        weights[4 * i + j] = best[j][1] / sum
      }
    }
    for (let i = count; i < baseVertex.length; i++) {
      const src = 4 * baseVertex[i]
      if (src >= 4 * count) throw Error('Invalid stocking seam support.')
      joints.copyWithin(4 * i, src, src + 4)
      weights.copyWithin(4 * i, src, src + 4)
    }
    geometry.setAttribute('skinIndex', new BufferAttribute(joints, 4))
    geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  }
}

// Build on the fitted identity only. Never copy a displayed pose, a pulled
// mesh, or a pressure refinement into the neutral inverse bind.
export function neutralStockings(
  body: EpicEngine,
  frame: BodyFrame,
  items: GarmentItem[],
  visit: (item: GarmentItem, mesh: Object3D, shell: StockingShell, inactiveMarks: number) => void,
): void {
  const layers: StockingLayer[] = [],
    neutral = {...frame, refinement: null, seated: false, rightToe: false}
  for (const item of items.slice().reverse()) {
    if (!isFittedStocking(item)) continue
    const runtime = createFitted(body, item)
    try {
      // @ts-expect-error StockingLayer (types/B03.ts) types `top`/`bottom` as unknown; FittedLayer (types/B21.ts) wants numbers
      runtime.update(neutral, item, 0, '', layers)
      const shell = runtime.shell,
        mesh = runtime.group.children.find(obj => (obj as Mesh).geometry === shell?.geometry)
      if (!mesh || !shell) throw Error('Missing fitted stocking surface.')
      visit(item, mesh, shell, runtime.inactiveMarks?.length ?? 0)
      const {left, right, top, bottom, thickness} = runtime.cloth!
      layers.push({left, right, top, bottom, thickness})
    } catch (error) {
      throw Error(
        'Cannot bind “' +
          item.name +
          '”. ' +
          (error as Error).message +
          ' Check its fit or hide this layer before exporting.',
        {cause: error},
      )
    } finally {
      runtime.dispose()
    }
  }
}

// List the meshes that actually survived compaction and material baking.
// A requested supported layer may never silently disappear from the file.
export function garmentReport(items: GarmentItem[], owners: GarmentOwner[], mode: string): GarmentReport {
  const included: GarmentReport['included'] = [],
    omitted: GarmentReport['omitted'] = [],
    seen = new Set<string>()
  for (const {id, name, type, inactiveMarks} of owners) {
    if (seen.has(id)) continue
    seen.add(id)
    included.push(inactiveMarks ? {id, name, type, inactiveMarks} : {id, name, type})
  }
  for (const item of items) {
    if (seen.has(item.id)) continue
    if (mode !== 'multi' && isFittedStocking(item))
      throw Error(
        'Missing stocking “' + item.name + '”. Check its cut and damage or hide the garment before exporting.',
      )
    const {id, name, type} = item
    const reason =
      mode === 'multi'
        ? 'Multi-weight rigs omit garments'
        : mode === 'neutral'
          ? 'No neutral binding'
          : 'No visible mesh'
    omitted.push({id, name, type, reason})
  }
  return {mode, included, omitted}
}
