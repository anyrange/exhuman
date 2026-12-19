import type {SandBuilder} from '../types/B23.ts'
import type {CutBody, NightDesign, PanelCut, StretchCut, StretchFrame, TriangleTree} from '../types/B24.ts'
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

// Small hard fittings and jewellery can lie closer than a fabric panel.
// Keep the same separation for construction, worker refit and direct edits.
export function project(tree: TriangleTree, p: Float32Array, contacts: Float32Array | null, clearance = 0.002): void {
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
  project(
    bodyColliders(body, ref)[0].tree,
    base,
    contacts,
    (nightDesigns as unknown as Record<string, NightDesign>)[item.type]?.clearance,
  )
  return {positions, uv, occlusion, base, contacts}
}
