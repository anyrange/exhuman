// Data picked by the user stays distinct from the installed models. Decode
// the bytes using the requested codec, never resolve a supplied filename.
export {stateType} from '../state/binary.ts'
export {fingerprint} from '../state/source.ts'
import type {CreatorRoot} from '../types/state.ts'

export async function dnaKind(bytes: Uint8Array): Promise<'face' | 'body'> {
  const {sniffDNA} = await import('../dna/index.ts')
  return (await sniffDNA(bytes)) === 'face' ? 'face' : 'body'
}

// Accept legacy projects with no format tag. The codecs verify topology,
// layers and template versions before exposing any fitted measurements.
export async function readIdentity(
  root: CreatorRoot,
  kind: string,
  bytes: Uint8Array<ArrayBuffer>,
  metadata: {format?: string; id?: string; name?: string} = {},
) {
  if (kind !== 'face' && kind !== 'body') throw Error('Unknown character identity type.')
  if (metadata.format === 'creator-' + kind) {
    if (kind === 'face') return (await import('../state/face.ts')).importCreatorFace(root, bytes, metadata)
    return (await import('../state/body.ts')).importCreatorBody(root, bytes, metadata)
  }
  if (kind === 'face') return (await import('../dna/face.ts')).importFaceDNA(root, bytes)
  return (await import('../dna/index.ts')).importBodyDNA(root, bytes)
}
