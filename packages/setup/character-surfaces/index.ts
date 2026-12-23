// Eye, face and makeup textures.
import {fileURLToPath} from 'node:url'
import {type PythonConverter, type PythonRun, numbered, pinnedInputs} from '../python-converter.ts'
import {verifiedOutputs} from '../results.ts'
import pins from '../character-pins.json' with {type: 'json'}
import recipe from './recipe.json' with {type: 'json'}

const script = fileURLToPath(new URL('convert.py', import.meta.url))

/** Loads the texture decoder and everything else a conversion needs, and converts nothing. */
export const decoderTest: PythonRun = {
  step: 'Testing the local texture decoder',
  script,
  args: ['--check'],
  decoder: true,
  timeout: 300000,
}

export const surfaces: PythonConverter = {
  checking: 'Verifying surface files and texture metadata',
  runs: async ({sources}) => [
    {
      step: 'Preparing eye textures, makeup masks, lashes and dental materials',
      script,
      input: JSON.stringify({
        inputs: await pinnedInputs(pins.groups.surfaces.inputs, sources),
        outputs: recipe.outputs,
      }),
      decoder: true,
      results: numbered(recipe.outputs),
      timeout: 300000,
    },
  ],
  outputs: async ([result]) => verifiedOutputs(recipe.outputs, result?.files ?? []),
}
