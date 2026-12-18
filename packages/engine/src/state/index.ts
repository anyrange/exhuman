import {exportCreatorBody} from './body.ts'
import {exportCreatorFace} from './face.ts'
import {neutralState} from '../rig/schema.ts'
import {getAsset} from '../app/storage.ts'
import {readBodyState} from './binary.ts'
import type {CreatorBodyFile, CreatorRoot, EditorState, FittedBody} from '../types/state.ts'

/** The editor members creatorFiles() uses (a narrow view of the editor context). */
export interface CreatorFilesHost {
  runtime: {root: CreatorRoot}
  s: EditorState
  activeFile: CreatorBodyFile | null | undefined
  fitIdentity(follow: boolean, state: EditorState, options: {bodyStateOnly: boolean}): FittedBody
  draw(): void
  repaint(): void
}

export async function creatorFiles(
  ctx: CreatorFilesHost,
  kinds: Array<'face' | 'body'> = ['face', 'body'],
): Promise<{body?: Uint8Array; face?: Uint8Array}> {
  const b = ctx.runtime.root,
    s = neutralState(ctx.s)
  const fit = (state: EditorState) => ctx.fitIdentity(false, state, {bodyStateOnly: true})
  const files: {body?: Uint8Array; face?: Uint8Array} = {}
  try {
    // The wrapper's four normal sets belong to BodyState. The displayed
    // mesh already has the current face and may also have an expression.
    const body = s.attachments.body
    const originalBody =
      body?.format === 'creator-body' ? ((await getAsset(body.id)) as ArrayBuffer | Uint8Array) : null
    const bytes = await exportCreatorBody(b, s, ctx.activeFile, fit, originalBody)
    if (kinds.includes('body')) files.body = bytes
    if (kinds.includes('face')) {
      const face = s.attachments.face
      const source =
        face?.format === 'creator-face' && s.head.preset === 'dna:' + face.id
          ? ((await getAsset(face.id)) as ArrayBuffer | Uint8Array)
          : null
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
