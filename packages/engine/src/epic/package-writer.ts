// Package writers produce bytes in memory. The caller controls the local save,
// download gate and filename. None of these paths writes to the installed pack.
import type {BodyExportOptions} from '../types/B03.ts'
import type {CreatorFilesHost} from '../state/index.ts'
import type {DocumentSlice, RuntimeSlice} from '../types/context.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {EditorState} from '../types/state.ts'

export function writeDNA(
  root: EpicEngine,
  kind: 'face',
  model: EpicFrame | null,
  state: {name?: string; head?: Partial<EditorState['head']>},
  options?: {includeMetadata?: boolean},
): Promise<Uint8Array<ArrayBuffer>>
export function writeDNA(
  root: EpicEngine,
  kind: string,
  model: EpicFrame,
  state: EditorState,
  options?: {includeMetadata?: boolean},
): Promise<Uint8Array<ArrayBuffer>>
export async function writeDNA(
  root: EpicEngine,
  kind: string,
  model: EpicFrame | null,
  state: EditorState | {name?: string; head?: Partial<EditorState['head']>},
  {includeMetadata = true}: {includeMetadata?: boolean} = {},
) {
  const {name, head} = state
  if (kind === 'face') {
    const {exportFaceDNA} = await import('../dna/face.ts')
    return exportFaceDNA(root, {head, name, includeMetadata})
  }
  if (kind !== 'combined' && kind !== 'body') throw Error('Unknown character DNA layout.')
  const {exportBodyDNA} = await import('../dna/index.ts')
  return exportBodyDNA(root, model!, {variant: kind, name, state, includeMetadata} as BodyExportOptions)
}

export async function writeRecords(
  ctx: CreatorFilesHost,
  kinds?: Array<'face' | 'body'>,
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
  ctx: CreatorFilesHost & Pick<DocumentSlice, 'snapshot'> & Pick<RuntimeSlice, 'runtime' | 'activeFile'>,
  kind: string,
): Promise<{bytes: Uint8Array | undefined; suffix: string; type?: string}> {
  if (!isCharacterFile(kind)) throw Error('Unsupported character package output.')
  if (kind === 'templates') {
    const {templates} = await import('../conform/apply.ts')
    return {bytes: await templates(ctx), suffix: '-templates.zip', type: 'application/zip'}
  }
  const part = kind === 'bodyState' ? 'body' : 'face'
  const files = await writeRecords(ctx, [part])
  return {bytes: files[part], suffix: '.' + part}
}
