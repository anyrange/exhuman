// The body model from the one pinned body_model.dna. It runs in this process.
import {endianness} from 'node:os'
import {encodeBody} from './archive.ts'
import {decodeBody} from './dna.ts'
import {masks, surface} from './geometry.ts'
import {rig} from './rig.ts'

/** Converts the publisher's file. `step` reports what comes next and lets other work run in between. */
export async function convertBody(source: Buffer, step: (message: string) => Promise<void>): Promise<Uint8Array> {
  if (endianness() !== 'LE') throw Error('The body converter requires a little-endian machine.')
  await step('Verifying the body model')
  const dna = decodeBody(source)
  await step('Preparing the body surface and region masks')
  const mesh = surface(dna)
  const regions = masks(dna)
  await step('Building the skeleton and deformation weights')
  const skeleton = rig(dna)
  await step('Verifying and compressing the body archive')
  const archive = encodeBody(dna, {...mesh, ...skeleton, masks: regions.masks}, regions.regionNames)
  await step('Writing the verified body archive')
  return archive
}
