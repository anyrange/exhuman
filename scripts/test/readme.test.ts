// The README and the pages in docs/ without the assets: every relative link and anchor resolves,
// every picture is a reviewed one with alt text, and the built-in lists have the shape their
// generator writes. The lists come from the engine, which needs the assets; the integration suite
// (`vp run test:exh`) checks them against `exh catalog.list`.
import assert from 'node:assert/strict'
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs'
import {dirname, join, relative, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {test} from 'vite-plus/test'
import {CATALOG_KINDS} from '../../packages/contracts/src/commands/state.ts'
import {currentSection, FULL, KINDS, render, replaceSection, summary, SUMMARY, type Catalog} from '../readme/builtin.ts'

const root = fileURLToPath(new URL('../../', import.meta.url))
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const builtIn = readFileSync(join(root, 'docs/built-in.md'), 'utf8')
/** The README and every Markdown page directly in docs/ (docs/internals has no pictures). */
const pages = [
  'README.md',
  ...readdirSync(join(root, 'docs'))
    .filter(name => name.endsWith('.md'))
    .map(name => `docs/${name}`),
]
const listed = readFileSync(join(root, 'scripts/audit/readme-images.txt'), 'utf8')
  .split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('#'))
  .map(line => line.split(/\s+/)[0] ?? '')

/** Markdown without fenced code blocks and inline code, where links are not links. */
const prose = (text: string) => text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '')

/** GitHub's heading anchors, plus explicit `id` and `name` attributes. */
function anchors(text: string): Set<string> {
  const found = new Set<string>()
  const seen = new Map<string, number>()
  for (const [, heading] of prose(text).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const slug = (heading ?? '')
      .replace(/<[^>]+>/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\- _]/gu, '')
      .replace(/ /g, '-')
    const n = seen.get(slug) ?? 0
    seen.set(slug, n + 1)
    found.add(n ? `${slug}-${n}` : slug)
  }
  for (const [, id] of text.matchAll(/\s(?:id|name)="([^"]+)"/g)) found.add(id ?? '')
  return found
}

/** Every link and image target in a Markdown file: `[x](target)`, `src="…"`, `href="…"`, `[x]: target`. */
function targets(text: string): Array<string> {
  const body = prose(text)
  return [
    ...[...body.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map(m => m[1] ?? ''),
    ...[...body.matchAll(/\s(?:src|href|srcset)="([^"]+)"/g)].map(m => m[1] ?? ''),
    ...[...body.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/gm)].map(m => m[1] ?? ''),
  ]
}

test('every relative link and anchor in the README and docs/ resolves', () => {
  const missing: Array<string> = []
  for (const page of pages) {
    const here = join(root, page)
    for (const target of targets(readFileSync(here, 'utf8'))) {
      if (/^(https?:|mailto:)/.test(target)) continue
      const [path = '', anchor] = target.split('#')
      const file = path ? resolve(dirname(here), decodeURIComponent(path)) : here
      if (!file.startsWith(root) || !existsSync(file)) {
        missing.push(`${page}: ${target}`)
        continue
      }
      if (anchor === undefined) continue
      if (!file.endsWith('.md') || statSync(file).isDirectory()) continue
      if (/^L\d+/.test(anchor)) continue
      if (!anchors(readFileSync(file, 'utf8')).has(anchor)) missing.push(`${page}: ${target}`)
    }
  }
  assert.deepEqual(missing, [], `links that do not resolve: ${missing.join(', ')}`)
})

test('every picture is a listed, reviewed image with alt text, and every listed image is used', () => {
  const used = new Set<string>()
  const problems: Array<string> = []
  for (const page of pages) {
    const body = prose(readFileSync(join(root, page), 'utf8'))
    const sources: Array<string> = []
    for (const [tag] of body.matchAll(/<img\b[^>]*>/g)) {
      const src = /\ssrc="([^"]+)"/.exec(tag)?.[1] ?? ''
      if (!/\salt="[^"]{8,}"/.test(tag)) problems.push(`${page}: no alt text: ${src}`)
      sources.push(src)
    }
    for (const [, alt, src] of body.matchAll(/!\[([^\]]*)\]\(([^)\s]+)/g)) {
      if ((alt ?? '').length < 8) problems.push(`${page}: no alt text: ${src}`)
      sources.push(src ?? '')
    }
    for (const src of sources) {
      if (/^https?:/.test(src)) continue
      const name = relative(join(root, 'docs/images'), resolve(root, dirname(page), src))
      if (dirname(name) !== '.' || !listed.includes(name)) problems.push(`${page}: not a listed image: ${src}`)
      used.add(name)
    }
  }
  for (const name of listed) if (!used.has(name)) problems.push(`listed but used nowhere: ${name}`)
  assert.deepEqual(problems, [])
})

test('the README pictures are small', () => {
  const big = listed
    .map(name => [name, statSync(join(root, 'docs/images', name)).size] as const)
    .filter(([name, bytes]) => bytes > (name.startsWith('banner') ? 600_000 : 300_000))
  assert.deepEqual(big, [])
})

test('the built-in lists cover every catalog kind and have their generated shape', () => {
  assert.deepEqual([...KINDS].sort(), [...CATALOG_KINDS].sort())
  const full = currentSection(builtIn, FULL)
  assert.ok(full, 'docs/built-in.md has no lists between its markers')
  assert.match(full, /^\| What \| Built in \(CLI id\) \|$/m)
  assert.match(full, /<summary>All \d+ garments/)
  const short = currentSection(readme, SUMMARY)
  assert.ok(short, 'README.md has no Built in table between its markers')
  assert.match(short, /^\| What \| Count \| For example \(CLI id\) \|$/m)
  assert.match(short, /^\| Garments \| \d+ \| /m)
})

test('the Built in generator lists every row and replaces only its section', () => {
  const row = (id: string, more: object = {}) => ({id, name: `The ${id}`, ...more})
  const catalog = Object.fromEntries(KINDS.map(kind => [kind, [row(`${kind}-one`)]])) as Record<string, unknown>
  catalog.garments = [row('tee', {slot: 'top'}), row('boots', {slot: 'feet'}), row('bow', {type: 'ribbon'})]
  catalog.hairstyles = [row('Hair_A', {source: 'epic'}), row('bob', {source: 'procedural'})]
  catalog.clips = [{id: 'Idle', seconds: 45.3}]
  const section = render(catalog as unknown as Catalog)
  for (const kind of KINDS)
    if (!['garments', 'hairstyles', 'clips', 'eyes', 'tones', 'finishes'].includes(kind))
      assert.ok(section.includes(`\`${kind}-one\``), kind)
  assert.match(section, /\| Tops \| The tee `tee` \|/)
  assert.match(section, /\| Shoes \| The boots `boots` \|/)
  assert.match(section, /\| Accessories \| The bow `bow` \|/)
  assert.match(section, /1 studio groom: The Hair_A `Hair_A`\. 1 procedural cut: The bob `bob`/)
  assert.match(section, /`Idle` \(45 s\)/)
  assert.match(section, /1 tone \(`0` light to `0` deep/)
  assert.match(section, /1 eye preset \(`1` to `1`/)
  assert.match(section, /1 finish: The finishes-one;/)
  const page = `# Title\n\nbefore\n\n${currentSection(builtIn)}\n\nafter\n`
  const next = replaceSection(page, section)
  assert.equal(currentSection(next), section)
  assert.ok(next.startsWith('# Title\n\nbefore\n\n') && next.endsWith('\n\nafter\n'))
  // The short table has its own markers, so writing one section leaves the other alone.
  const short = summary(catalog as unknown as Catalog)
  assert.match(short, /^\| Garments \| 3 \| The tee `tee`, The boots `boots`, The bow `bow` \|$/m)
  assert.match(short, /^\| Hand and foot poses \| 2 \| /m)
  const both = replaceSection(`${section}\n\n${SUMMARY.start}\n${SUMMARY.end}\n`, short, SUMMARY)
  assert.equal(currentSection(both, SUMMARY), short)
  assert.equal(currentSection(both, FULL), section)
})
