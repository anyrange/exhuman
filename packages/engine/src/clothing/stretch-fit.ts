import type {SandBuilder} from '../types/garments.ts'
import type {CutBody, PanelCut, StretchCut, StretchFrame, TriangleTree} from '../types/wardrobe.ts'
import type {GarmentItem} from '../types/state.ts'
import {jacketBuilder} from './jacket-builder.ts'
import {bodyColliders} from './cloth-contact.ts'
import {nightDesigns} from './night.ts'
import {sandTop} from './sand-top.ts'
import {sandShorts} from './sand-shorts.ts'

export const stretchCuts: Record<string, PanelCut[]> = {
  sandTop: [sandTop],
  sandShorts: [sandShorts],
  ...Object.fromEntries(Object.entries(nightDesigns).map(([type, design]) => [type, [design.cut]])),
}

export function cutPanels(
  body: CutBody,
  ref: StretchFrame,
  item: Pick<GarmentItem, 'type' | 'regions'>,
  parts = stretchCuts[item.type],
): StretchCut {
  const builder = jacketBuilder(ref)
  if (Object.hasOwn(nightDesigns, item.type)) builder.occlusion = []
  for (const part of parts) part(builder as SandBuilder, body, ref, item)
  const cut: StretchCut = builder.finish()
  if (builder.occlusion) {
    cut.occlusion = new Float32Array(cut.regions.length)
    builder.occlusion.forEach((v, i) => (cut.occlusion![i] = v))
  }
  return cut
}

// Whether a frame still holds the pose the garment was cut in. Pressure from tight layers and soft
// tissue move the skin a little without moving a joint.
export function heldAsCut(ref: {joints: ArrayLike<number>}, frame: {joints: ArrayLike<number>}): boolean {
  for (let i = 0; i < ref.joints.length; i++) if (Math.abs(ref.joints[i] - frame.joints[i]) > 0.003) return false
  return true
}

// Small hard fittings and jewellery can lie closer than a fabric panel.
// Keep the same separation for construction, worker refit and direct edits.
export function project(
  tree: TriangleTree,
  p: Float32Array,
  contacts: Float32Array | null,
  clearance = 0.002,
  asCut = false,
): void {
  const radius = 0.032,
    limit = contacts ? Infinity : radius
  for (let i = 0; i < p.length; i += 3) {
    // A loose fold needs the nearest triangle even outside the collision
    // radius. Search once, then only project points inside the radius.
    if (!tree.closest(p[i], p[i + 1], p[i + 2], limit, null)) continue
    if (contacts) {
      contacts[i] = tree.face
      contacts[i + 1] = tree.u
      contacts[i + 2] = tree.v
      if (tree.dx * tree.dx + tree.dy * tree.dy + tree.dz * tree.dz >= radius * radius) continue
    }
    const gap = tree.dx * tree.nx + tree.dy * tree.ny + tree.dz * tree.nz
    if (gap >= clearance) continue
    // A thin armpit folds the skin into slivers that face any way. Cloth bridging it finds the edge of
    // one some way off, and following that normal shreds the seam. Cloth under the skin finds a face.
    // Only as cut: once an arm comes down, the sleeve does need pushing out of that fold.
    const edge = asCut && Math.min(tree.u, tree.v, 1 - tree.u - tree.v) < 0.001
    if (edge && tree.dx * tree.dx + tree.dy * tree.dy + tree.dz * tree.dz > 0.008 * 0.008) continue
    const d = clearance - gap
    p[i] += tree.nx * d
    p[i + 1] += tree.ny * d
    p[i + 2] += tree.nz * d
  }
}

// A change of relief leaves the panel topology, seams and materials
// intact. Return only attributes that depend on the new fitting surface.
export function refitStretch(body: CutBody, ref: StretchFrame, item: Pick<GarmentItem, 'type' | 'regions'>) {
  const {positions, uv, occlusion} = cutPanels(body, ref, item)
  const base = positions.slice(),
    contacts = new Float32Array(base.length)
  project(bodyColliders(body, ref)[0].tree, base, contacts, nightDesigns[item.type]?.clearance, true)
  return {positions, uv, occlusion, base, contacts}
}
