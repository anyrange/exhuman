import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import files from '../pack-files.json' with {type: 'json'}
import pins from '../character-pins.json' with {type: 'json'}
import {validate} from '../package-store.ts'
import {verifiedOutput} from '../character-tools/results.ts'
import {stageDecoder, runCharacterPython} from './decoder.ts'
import type {Availability, Cancellable, PinnedSource} from '../types.ts'

const script = fileURLToPath(new URL('convert.py', import.meta.url))
const inputs = new Map(
  pins.groups.grooms.inputs.map(name => [
    name.slice(0, -'.uasset'.length),
    (pins.inputs as Record<string, PinnedSource>)[name]!,
  ]),
)

async function run<A>(signal: AbortSignal | undefined, convert: (dir: string) => Promise<A>) {
  signal?.throwIfAborted()
  const dir = await mkdtemp(join(tmpdir(), 'exhuman-groom-'))
  try {
    await stageDecoder(dir)
    signal?.throwIfAborted()
    return await convert(dir)
  } finally {
    await rm(dir, {force: true, recursive: true, maxRetries: 3})
  }
}

export async function checkGroom({signal}: Cancellable = {}): Promise<Availability> {
  try {
    await run(signal, cwd => runCharacterPython(script, ['check'], {cwd, signal}))
    return {available: true}
  } catch (error) {
    signal?.throwIfAborted()
    return {
      available: false,
      reason: (error as Error).message.startsWith('Set EXH_')
        ? (error as Error).message
        : 'Supply a licensed decoder with EXH_GROOM_OODLE and a compatible Python environment with EXH_CHARACTER_PYTHON.',
    }
  }
}

// Unpack, rebind and reduce the requested style. Neither the compressed
// uasset nor the intermediate decoded curves are installed in the editor.
export async function convertGroom({
  cut,
  asset,
  body,
  signal,
}: Cancellable & {cut: string; asset: Buffer; body: Buffer}) {
  signal?.throwIfAborted()
  if (!inputs.has(cut)) throw Error('Unknown studio hairstyle.')
  validate(asset, inputs.get(cut)!)
  validate(body, files['Runtime/epic/form-v1.bin'])
  return run(signal, async cwd => {
    const options = {mode: 0o600, flag: 'wx', signal}
    await writeFile(join(cwd, 'source.uasset'), asset, options)
    await writeFile(join(cwd, 'body.bin'), body, options)
    await runCharacterPython(script, [cut], {cwd, signal})
    const binary = await readFile(join(cwd, 'result.bin'), {signal})
    return verifiedOutput('Runtime/epic/grooms/' + cut + '.bin', binary)
  })
}
