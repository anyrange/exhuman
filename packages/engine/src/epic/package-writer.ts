// @ts-nocheck -- phase-1 untyped; remove when typed (batch B01)
// Package writers produce bytes in memory. The caller controls the local save,
// download gate and filename. None of these paths writes to the installed pack.
export async function writeDNA(root, kind, model, state, {includeMetadata = true} = {}) {
  const {name, head} = state
  if (kind === 'face') {
    const {exportFaceDNA} = await import('../dna/face.ts')
    return exportFaceDNA(root, {head, name, includeMetadata})
  }
  if (kind !== 'combined' && kind !== 'body') throw Error('Unknown character DNA layout.')
  const {exportBodyDNA} = await import('../dna/index.ts')
  return exportBodyDNA(root, model, {variant: kind, name, state, includeMetadata})
}

export async function writeRecords(ctx, kinds) {
  const {creatorFiles} = await import('../state/index.ts')
  return creatorFiles(ctx, kinds)
}

// Only portable editing records and templates are standalone downloads.
const kinds = new Set(['bodyState', 'faceState', 'templates'])
export function isCharacterFile(kind) {
  return kinds.has(kind)
}
export async function writeCharacterFile(ctx, kind) {
  if (!isCharacterFile(kind)) throw Error('Unsupported character package output.')
  if (kind === 'templates') {
    const {templates} = await import('../conform/apply.ts')
    return {bytes: await templates(ctx), suffix: '-templates.zip', type: 'application/zip'}
  }
  const part = kind === 'bodyState' ? 'body' : 'face'
  const files = await writeRecords(ctx, [part])
  return {bytes: files[part], suffix: '.' + part}
}
