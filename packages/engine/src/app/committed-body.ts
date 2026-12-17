// @ts-nocheck -- phase-1 untyped; remove when typed (batch H1)
import {prepareContacts} from '../clothing/contact.ts'
import {createDynamics} from '../dynamics/engine.ts'

// Publication keeps the authored pose. Recompute only the worn garments'
// pressure, without borrowing the viewport's mutable buffers or recovery state.
export function committedBody(ctx) {
  const {model, s} = ctx
  if (s.engine !== 'epic' || s.look.clothing === false || model.baked || !s.wardrobe?.items?.length) return model
  const contacts = prepareContacts(s.wardrobe, undefined, model)
  if (!contacts.garments.length && !contacts.patches.length) return model
  return createDynamics(ctx.runtime.root, model).garments(model, s.dynamics, contacts)
}
