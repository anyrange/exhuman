// @ts-nocheck -- phase-1 untyped; remove when typed (batch F-B)
import {exportCreatorBody} from './body.ts'
import {exportCreatorFace} from './face.ts'
import {neutralState} from '../rig/schema.ts'
import {getAsset} from '../app/storage.ts'
import {readBodyState} from './binary.ts'

export async function creatorFiles(ctx, kinds = ['face', 'body']) {
  const b = ctx.runtime.root,
    s = neutralState(ctx.s)
  const fit = state => ctx.fitIdentity(false, state, {bodyStateOnly: true})
  const files = {}
  try {
    // The wrapper's four normal sets belong to BodyState. The displayed
    // mesh already has the current face and may also have an expression.
    const body = s.attachments.body
    const originalBody = body?.format === 'creator-body' ? await getAsset(body.id) : null
    const bytes = await exportCreatorBody(b, s, ctx.activeFile, fit, originalBody)
    if (kinds.includes('body')) files.body = bytes
    if (kinds.includes('face')) {
      const face = s.attachments.face
      const source =
        face?.format === 'creator-face' && s.head.preset === 'dna:' + face.id ? await getAsset(face.id) : null
      const positions = readBodyState(bytes).positions.map(x => x * 0.01)
      files.face = await exportCreatorFace(b, s.head, positions, source)
    }
    return files
  } finally {
    // The solver and preview skin share typed arrays. Never leave the
    // viewport or a subsequent GLB export in the temporary neutral pose.
    ctx.draw()
    ctx.repaint()
  }
}
