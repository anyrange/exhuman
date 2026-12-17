import {addonPath} from '../../services/addon-path.mjs'
import { readFile } from 'node:fs/promises'
import { loadBody, presets, poses } from '../../src/body/index.js'
import { contactDetector } from './contact.mjs'
const b = await loadBody({
  bytes: await readFile(addonPath('body/momentum.fmr')),
})
const detect = contactDetector(b)
function group(face) {
  const j = b.skinIndices[b.indices[face * 3] * 4]
  if (j === 0 || j === 1) return 'pelvis'
  if (j >= 2 && j <= 33) {
    const id = ((j - 2) % 16) + 2
    return (j <= 17 ? 'L' : 'R') + (id >= 13 || id === 2 ? 'thigh' : id === 3 || id > 8 ? 'calf' : 'foot')
  }
  if (j >= 38 && j <= 109) {
    const id = ((j - 38) % 36) + 38
    return (
      (j >= 74 ? 'L' : 'R') +
      (id === 38 ? 'clav' : id === 39 || id >= 69 ? 'arm' : id === 40 || id >= 65 ? 'fore' : 'hand')
    )
  }
  return b.jointNames[j]
}
function report(label, p) {
  const hits = detect(p),
    counts = {}
  for (const hit of hits) {
    const key = [...new Set(hit.map(group))].sort().join('+')
    counts[key] = (counts[key] || 0) + 1
  }
  console.log(
    label,
    hits.length,
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map((x) => x.join('='))
      .join(' ')
  )
  if (process.env.VERBOSE && hits.length) {
    for (const pair of hits
      .filter((pair) => !process.env.MATCH || pair.map(group).join('+').includes(process.env.MATCH))
      .slice(0, 5)) {
      console.log(
        pair
          .map((f) => {
            const v = b.indices[3 * f],
              q = b.anchor.slice(v * 3, v * 3 + 3)
            return group(f) + ':' + Array.from(q, (a) => Math.round(a * 1000)).join(',')
          })
          .join(' / ')
      )
    }
  }
}
const names = process.argv.slice(2)
if (!names.length) names.push(...Object.keys(presets))
report('neutral', b.evaluateRaw().positions)
for (const name of names)
  for (const pose of process.env.POSES?.split(',') ?? Object.keys(poses)) {
    report(name + ' ' + pose, b.evaluate(presets[name], pose).positions)
  }
