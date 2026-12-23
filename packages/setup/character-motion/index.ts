// The standing motion: one clip and its retargeting tables, printed one after another by the script.
import {fileURLToPath} from 'node:url'
import pins from '../character-pins.json' with {type: 'json'}
import {packFile} from '../pack-files.ts'
import {type PythonConverter, asRows, pinnedInputs} from '../python-converter.ts'
import {packArchive} from '../repack.ts'
import {verifiedBytes, verifiedOutput} from '../results.ts'

const {inputs, outputs} = pins.groups.motion
const clipKey = 'Runtime/motion/Idle.fmo'
/** The clip before compression, which is how the script prints it. */
const clip = {bytes: 2359720, sha256: '2b19ab85d9ab1381a5859a7aef5582ccde2af4aa526fa09fb915cbdf392f61e4'}
const printedSize = (key: string) => (key === clipKey ? clip.bytes : packFile(key).bytes)
const printed = outputs.reduce((sum, key) => sum + printedSize(key), 0)

export function motionParts(data: Buffer): ReadonlyMap<string, Buffer> {
  if (data.length !== printed)
    throw Error('Standing motion returned ' + data.length + ' bytes, expected ' + printed + '.')
  let offset = 0
  return new Map(
    outputs.map(key => {
      const bytes = data.subarray(offset, (offset += printedSize(key)))
      const file = key === clipKey ? packArchive(verifiedBytes('standing motion data', bytes, clip), 5) : bytes
      return [key, verifiedOutput(key, file)]
    }),
  )
}

export const motion: PythonConverter = {
  checking: 'Checking the clip and motion tables',
  runs: async ({sources}) => [
    {
      step: 'Building the standing motion and retargeting tables',
      script: fileURLToPath(new URL('./convert.py', import.meta.url)),
      input: JSON.stringify({
        sources: asRows(await pinnedInputs(inputs, sources)),
        outputs,
        clip: packFile(clipKey),
      }),
      timeout: 180000,
      maxOutput: printed + 65536,
    },
  ],
  outputs: async ([result]) => motionParts(result?.stdout ?? Buffer.alloc(0)),
}
