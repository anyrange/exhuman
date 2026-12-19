// Package writers produce bytes in memory. The caller controls the local save,
// download gate and filename. None of these paths writes to the installed pack.
import type {CreatorFilesHost} from '../state/index.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {EditorState} from '../types/state.ts'

export async function writeDNA(
  root: EpicEngine,
  kind: string,
  model: EpicFrame,
  state: EditorState,
  {includeMetadata = true}: {includeMetadata?: boolean} = {},
) {
  const {name, head} = state
  if (kind === 'face') {
    const {exportFaceDNA} = await import('../dna/face.ts')
    return exportFaceDNA(root, {head, name, includeMetadata})
  }
  if (kind !== 'combined' && kind !== 'body') throw Error('Unknown character DNA layout.')
  const {exportBodyDNA} = await import('../dna/index.ts')
  return exportBodyDNA(root, model, {variant: kind, name, state, includeMetadata} as Parameters<
    typeof exportBodyDNA
  >[2])
}

export async function writeRecords(
  ctx: CreatorFilesHost,
  kinds: Array<'face' | 'body'>,
): Promise<{body?: Uint8Array; face?: Uint8Array}> {
  const {creatorFiles} = await import('../state/index.ts')
  return creatorFiles(ctx, kinds)
}

// Only portable editing records and templates are standalone downloads.
const kinds = new Set(['bodyState', 'faceState', 'templates'])
export function isCharacterFile(kind: string): boolean {
  return kinds.has(kind)
}
export async function writeCharacterFile(
  ctx: CreatorFilesHost,
  kind: string,
): Promise<{bytes: Uint8Array | undefined; suffix: string; type?: string}> {
  if (!isCharacterFile(kind)) throw Error('Unsupported character package output.')
  if (kind === 'templates') {
    const {templates} = await import('../conform/apply.ts')
    // @ts-expect-error CreatorFilesHost (state/index.ts) omits the editor's snapshot(), which conform/apply.ts templates reads
    return {bytes: await templates(ctx), suffix: '-templates.zip', type: 'application/zip'}
  }
  const part = kind === 'bodyState' ? 'body' : 'face'
  const files = await writeRecords(ctx, [part])
  return {bytes: files[part], suffix: '.' + part}
}
