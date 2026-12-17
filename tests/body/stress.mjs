import {addonPath} from '../../services/addon-path.mjs'
import { readFile } from 'node:fs/promises'
import { loadBody, controls } from '../../src/body/index.js'
import { contactDetector } from './contact.mjs'
const b = await loadBody({
  bytes: await readFile(addonPath('body/momentum.fmr')),
})
const detect = contactDetector(b)
let seed = 1289
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
const count = Number(process.env.COUNT ?? 100),
  poses = process.env.POSES?.split(',') ?? ['a', 'relaxed', 'squat']
const sel = process.argv.slice(2).map(Number)
let bad = 0
for (let k = 0; k < count; k++) {
  const params = Object.fromEntries(
      controls.map((c) => [c.id, c.id === 'height' ? 175 : Math.round(rand() * 99)])
    ),
    pose = poses[k % poses.length]
  if (sel.length && !sel.includes(k)) continue
  const m = b.evaluate(params, pose)
  const hits = detect(m.positions)
  if (hits.length) {
    const pairs = {}
    for (const pair of hits) {
      const key = pair
        .map((x) => b.jointNames[b.skinIndices[b.indices[3 * x] * 4]])
        .sort()
        .join('+')
      pairs[key] = (pairs[key] || 0) + 1
    }
    bad++
    const keys = [
      'frame',
      'fullness',
      'muscle',
      'chest',
      'shoulders',
      'upperArms',
      'depth',
      'hips',
      'thighs',
      'knees',
      'calves',
      'ankles',
      'arch',
      'footLength',
    ]
    console.log(
      k,
      pose,
      hits.length,
      Object.entries(pairs)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map((x) => x.join('='))
        .join(' '),
      keys.map((id) => params[id]).join(' ')
    )
    if (process.env.VERBOSE)
      for (const n of [0, Math.floor(hits.length / 2)]) {
        console.log(
          hits[n]
            .map((f) =>
              Array.from(b.anchor.slice(b.indices[f * 3] * 3, b.indices[f * 3] * 3 + 3), (x) =>
                Math.round(x * 1000)
              )
            )
            .join(' / ')
        )
      }
  }
}
console.log({ bad, count: sel.length || count })
if (bad) process.exitCode = 1
