// The neutral head, its expressions and its surface detail.
import {fileURLToPath} from 'node:url'
import {packFile} from '../pack-files.ts'
import pins from '../character-pins.json' with {type: 'json'}
import {type PythonConverter, asRows, pinnedInputs} from '../python-converter.ts'
import {verifiedBytes} from '../results.ts'
import {compressHead} from './archive.ts'

const key = 'Runtime/head/model-v1.bin'
/** The archive before compression, so a report tells wrong data from another compressor. */
const payload = {bytes: 36161748, sha256: '304dc32c28cd890aaca1e64beba7acbd1ea9072b4798ce34a0192058eb7d9d4d'}

export const packHead = (data: Uint8Array): Buffer =>
  Buffer.from(verifiedBytes(key, compressHead(verifiedBytes('face model data', data, payload)), packFile(key)))

export const head: PythonConverter = {
  checking: 'Verifying the head model',
  runs: async ({sources}) => [
    {
      step: 'Building the head, rig and expression tables',
      script: fileURLToPath(new URL('./convert.py', import.meta.url)),
      input: JSON.stringify(asRows(await pinnedInputs(pins.groups.head.inputs, sources))),
      timeout: 180000,
      maxOutput: payload.bytes + 65536,
    },
  ],
  outputs: async ([result]) => new Map([[key, packHead(result?.stdout ?? Buffer.alloc(0))]]),
}
