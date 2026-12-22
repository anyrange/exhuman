import {mirrorRotation} from '../posing/ik.ts'
import type {IkContext} from '../types/posing.ts'
import type {EditorState, Vec3} from '../types/state.ts'

/** Write one joint's manual angles or offset; zero removes the entry. Angles also go to the paired joint. */
export function writeJoint(
  ctx: IkContext,
  s: EditorState,
  id: string,
  field: 'angles' | 'translations',
  values: Vec3,
  mirror = ctx.poseMirror,
): void {
  if (mirror && field === 'angles') mirrorRotation(ctx, id, values)
  if (values.some(x => Math.abs(x) > 1e-8)) s[field][id] = values
  else delete s[field][id]
}
