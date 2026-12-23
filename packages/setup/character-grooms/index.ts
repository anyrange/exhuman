// Studio hairstyles: unpack, rebind to the body and reduce each one. Neither the compressed publisher
// file nor the decoded curves are installed.
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import pins from '../character-pins.json' with {type: 'json'}
import {validate} from '../package-store.ts'
import type {PythonConverter} from '../python-converter.ts'
import {verifiedOutput} from '../results.ts'
import {sourcePin} from '../source-pins.ts'
import {basename} from 'node:path'

const script = fileURLToPath(new URL('convert.py', import.meta.url))
const {outputs} = pins.groups.grooms

export const grooms: PythonConverter = {
  needsBody: true,
  runs: ({sources, body}) =>
    Promise.all(
      outputs.map(async key => {
        const cut = basename(key, '.bin')
        const name = cut + '.uasset'
        const source = sources[name]
        if (!source || !body) throw Error('Missing converter input ' + name)
        return {
          step: 'Fitting ' + cut,
          script,
          args: [cut],
          files: {'source.uasset': validate(await readFile(source), sourcePin(name)), 'body.bin': body},
          decoder: true,
          results: ['result.bin'],
          timeout: 300000,
        }
      }),
    ),
  outputs: async results =>
    new Map(outputs.map((key, index) => [key, verifiedOutput(key, results[index]?.files[0] ?? Buffer.alloc(0))])),
}
