import {addonPath} from '../../services/addon-path.mjs'
// Dedicated numerical worker for scripts/body/parity.py. The stdout protocol
// carries float32 arrays, never full 3D assets or rendered images.
import { readFile } from 'node:fs/promises'
import { loadBody } from '../../src/body/index.js'

const body = await loadBody({
  bytes: await readFile(addonPath('body/momentum.fmr')),
})
const bytes = []
for await (const chunk of process.stdin) bytes.push(chunk)
const samples = JSON.parse(Buffer.concat(bytes).toString('utf8'))
for (const { identity, parameters, expression, correctives } of samples) {
  const { positions, joints, rotations, scales } = body.evaluateRaw(
    identity,
    parameters,
    expression,
    correctives
  )
  const xyz = new Float32Array(73639 * 3)
  for (let i = 0; i < body.vertexCount; i++) {
    const j = body.baseIndex[i]
    for (let k = 0; k < 3; k++) xyz[3 * j + k] = positions[3 * i + k]
  }
  for (const f of [xyz, joints, rotations, scales])
    process.stdout.write(Buffer.from(new Uint8Array(f.buffer)))
}
