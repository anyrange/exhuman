#!/usr/bin/env node
// Counts the engine sources that are still untyped: every `// @ts-nocheck` line in
// packages/engine/src, per batch (from the phase-1a header) and in total.
//
//   node scripts/port/status.mjs            print the counts
//   node scripts/port/status.mjs --check    also fail when a count is higher than in nocheck-budget.json
//   node scripts/port/status.mjs --update   write the current counts to nocheck-budget.json
//
// The budget only goes down: a batch removes the line from its own files, nobody adds one.
// CI runs --check, so a count that goes up fails; lower the budget with --update after merges.
import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// EXH_PORT_ROOT points the check at another checkout (the tests use a scratch repository).
const root = process.env.EXH_PORT_ROOT
  ? resolve(process.env.EXH_PORT_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const budgetPath = join(root, 'scripts/port/nocheck-budget.json')
const HEADER = /^\/\/ @ts-nocheck -- phase-1 untyped; remove when typed \(batch ([\w-]+)\)$/
const NOCHECK = /@ts-nocheck\b/

const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'packages/engine/src'],
  {
    cwd: root,
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter(path => /\.(?:[mc]?ts|tsx)$/.test(path))

const counts = {}
const odd = []
let typed = 0
let javascript = 0
for (const file of files) {
  let text
  try {
    text = readFileSync(join(root, file), 'utf8')
  } catch {
    continue // deleted in the working tree
  }
  if (!NOCHECK.test(text)) {
    typed++
    continue
  }
  const first = text.startsWith('#!') ? text.split('\n')[1] : text.split('\n')[0]
  const batch = HEADER.exec(first ?? '')?.[1]
  if (!batch) odd.push(file)
  counts[batch ?? 'other'] = (counts[batch ?? 'other'] ?? 0) + 1
}
for (const path of execFileSync('git', ['ls-files', 'packages/engine/src'], {cwd: root, encoding: 'utf8'}).split('\n'))
  if (/\.(?:[mc]?js|jsx)$/.test(path)) javascript++
const total = Object.values(counts).reduce((a, b) => a + b, 0)
const order = Object.keys(counts).sort((a, b) => a.localeCompare(b))

console.log('@ts-nocheck per batch:')
for (const batch of order) console.log(`  ${batch.padEnd(6)} ${String(counts[batch]).padStart(4)}`)
console.log(`  total  ${String(total).padStart(4)}`)
console.log(`TypeScript files without @ts-nocheck: ${typed}; JavaScript files left in src: ${javascript}`)
for (const file of odd) console.log(`  @ts-nocheck without the phase-1 header: ${file}`)

const args = process.argv.slice(2)
if (args.includes('--update')) {
  mkdirSync(dirname(budgetPath), {recursive: true})
  writeFileSync(
    budgetPath,
    JSON.stringify({total, batches: Object.fromEntries(order.map(b => [b, counts[b]]))}, null, 2) + '\n',
  )
  console.log(`wrote ${budgetPath}`)
} else if (args.includes('--check')) {
  const budget = JSON.parse(readFileSync(budgetPath, 'utf8'))
  const over = order
    .filter(batch => counts[batch] > (budget.batches[batch] ?? 0))
    .map(batch => `${batch} has ${counts[batch]}, budget ${budget.batches[batch] ?? 0}`)
  if (total > budget.total) over.unshift(`total ${total}, budget ${budget.total}`)
  if (over.length) {
    console.error(`port:status: FAIL, more @ts-nocheck files than nocheck-budget.json allows:\n  ${over.join('\n  ')}`)
    process.exitCode = 1
  } else if (total < budget.total)
    console.log(
      `port:status: PASS, ${budget.total - total} below the budget; lower it with \`vp run port:status --update\``,
    )
  else console.log('port:status: PASS')
}
