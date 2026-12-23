// Local converter for the single body_model.dna revision listed in the
// character catalog. The caller owns staging and final installation.
import {constants} from 'node:fs'
import {mkdir, open, unlink} from 'node:fs/promises'
import {endianness} from 'node:os'
import {dirname, isAbsolute} from 'node:path'
import {setImmediate as yieldTask} from 'node:timers/promises'
import {decodeBody, bodyInput} from './dna.ts'
import {surface, masks} from './geometry.ts'
import {rig} from './rig.ts'
import {encodeBody} from './archive.ts'
import type {ConvertJob} from '../types.ts'

async function readSource(path: string, signal?: AbortSignal) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size !== bodyInput.bytes) throw Error('Unexpected body model size or file type.')
    return decodeBody(await file.readFile({signal}))
  } finally {
    await file.close()
  }
}

export async function convertBody({
  source,
  output,
  signal,
  progress = () => {},
}: Pick<ConvertJob, 'signal' | 'progress'> & {source: string; output: string}) {
  if (!isAbsolute(source) || !isAbsolute(output))
    throw Error('Expected absolute paths for the source DNA and staged body archive.')
  if (endianness() !== 'LE') throw Error('The body converter requires a little-endian machine.')
  async function step(message: string) {
    signal?.throwIfAborted()
    progress(message)
    await yieldTask(undefined, {signal})
  }

  await step('Verifying the body model')
  const dna = await readSource(source, signal)
  await step('Preparing the body surface and region masks')
  const mesh = surface(dna),
    regions = masks(dna)
  await step('Building the skeleton and deformation weights')
  const skeleton = rig(dna)
  await step('Verifying and compressing the body archive')
  const bytes = encodeBody(dna, {...mesh, ...skeleton, masks: regions.masks}, regions.regionNames)
  await step('Writing the verified body archive')
  await mkdir(dirname(output), {mode: 0o700, recursive: true})
  const file = await open(output, 'wx', 0o600)
  try {
    try {
      await file.writeFile(bytes, {signal})
    } finally {
      await file.close()
    }
    signal?.throwIfAborted()
  } catch (error) {
    await unlink(output)
    throw error
  }
}
