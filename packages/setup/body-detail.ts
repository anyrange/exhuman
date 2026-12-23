import {packBodyDetail} from '../engine/src/platform/body-detail.ts'
export {packBodyDetail}
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {promisify} from 'node:util'
import {gunzip} from 'node:zlib'
import sources from './body-sources.json' with {type: 'json'}

const decompress = promisify(gunzip)

async function decode(path: string, index: number) {
  const packed = await readFile(path)
  if (createHash('sha256').update(packed).digest('hex') !== sources.textures[index])
    throw Error('Unexpected body surface archive')
  return packBodyDetail(await decompress(packed, {maxOutputLength: 12 * 2048 * 2048}), 2048)
}

// Serialize decompression and keep just the most recent 16 MiB result.
let last: {path: string; index: number; result: Promise<Uint8Array>} | null | undefined
export function bodyDetail(path: string, index = 2): Promise<Uint8Array> {
  if (last?.path === path && last.index === index) return last.result
  const result = Promise.resolve(last?.result)
    .catch(() => {})
    .then(() => decode(path, index))
  last = {path, index, result}
  result.catch(() => {
    if (last?.result === result) last = null
  })
  return result
}
