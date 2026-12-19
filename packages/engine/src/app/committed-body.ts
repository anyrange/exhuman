import {prepareContacts} from '../clothing/contact.ts'
import {createDynamics} from '../dynamics/engine.ts'
import type {DocumentSlice, RuntimeSlice} from '../types/context.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'

// Publication keeps the authored pose. Recompute only the worn garments'
// pressure, without borrowing the viewport's mutable buffers or recovery state.
export function committedBody(ctx: Pick<DocumentSlice, 's'> & Pick<RuntimeSlice, 'runtime' | 'model'>) {
  const {model, s} = ctx as {model: EpicFrame & {baked?: boolean}; s: DocumentSlice['s']}
  if (s.engine !== 'epic' || s.look.clothing === false || model.baked || !s.wardrobe?.items?.length) return model
  const contacts = prepareContacts(s.wardrobe, undefined, model)
  if (!contacts.garments.length && !contacts.patches.length) return model
  // @ts-expect-error clothing/contact.ts (B24) is untyped: its inferred garment loads are not GarmentLoad
  return createDynamics(ctx.runtime.root as EpicEngine, model).garments(model, s.dynamics, contacts)
}
