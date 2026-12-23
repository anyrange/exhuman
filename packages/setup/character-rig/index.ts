// Skin weights, dental and fitting data.
import {fileURLToPath} from 'node:url'
import pins from '../character-pins.json' with {type: 'json'}
import {type PythonConverter, numbered, pinnedInputs} from '../python-converter.ts'
import {verifiedOutputs} from '../results.ts'

const {inputs, outputs} = pins.groups.rig

export const rig: PythonConverter = {
  checking: 'Checking rig and pose data',
  runs: async ({sources}) => {
    const results = numbered(outputs)
    const job = {
      sources: await pinnedInputs(inputs, sources),
      outputs: Object.fromEntries(outputs.map((key, index) => [key, results[index]])),
    }
    return [
      {
        step: 'Preparing skin weights and facial fitting data',
        script: fileURLToPath(new URL('./convert.py', import.meta.url)),
        input: JSON.stringify(job),
        results,
        timeout: 180000,
      },
    ]
  },
  outputs: async ([result]) => verifiedOutputs(outputs, result?.files ?? []),
}
