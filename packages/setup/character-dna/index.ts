// DNA templates and posing data, and the layout of the sculpt handles: one script with two modes.
import {fileURLToPath} from 'node:url'
import pins from '../character-pins.json' with {type: 'json'}
import {type PythonConverter, numbered, pinnedInputs} from '../python-converter.ts'
import {verifiedOutputs} from '../results.ts'
import dnaRecipe from './recipe.json' with {type: 'json'}

const script = fileURLToPath(new URL('./convert.py', import.meta.url))

export const dna: PythonConverter = {
  checking: 'Checking the DNA and posing files',
  runs: async ({sources}) => [
    {
      step: 'Building DNA templates, posing controls and topology',
      script,
      args: ['dna'],
      input: JSON.stringify(await pinnedInputs(pins.groups.dna.inputs, sources)),
      results: numbered(dnaRecipe.outputs),
      timeout: 300000,
    },
  ],
  outputs: async ([result]) => verifiedOutputs(dnaRecipe.outputs, result?.files ?? []),
}

const {inputs, outputs} = pins.groups.handles
export const handles: PythonConverter = {
  checking: 'Checking the face control layout',
  runs: async ({sources}) => [
    {
      step: 'Measuring face controls',
      script,
      args: ['handles'],
      input: JSON.stringify(await pinnedInputs(inputs, sources)),
      decoder: true,
      results: numbered(outputs),
      timeout: 300000,
    },
  ],
  outputs: async ([result]) => verifiedOutputs(outputs, result?.files ?? []),
}
