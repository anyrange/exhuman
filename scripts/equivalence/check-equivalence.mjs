#!/usr/bin/env node
// Type-only port equivalence checker.
//
//   node check-equivalence.mjs --pairs pairs.json [--map map.json] [--literals literals.json] [--json]
//   node check-equivalence.mjs <orig.js> <port.ts> [--orig-root DIR --port-root DIR] [--map map.json]
//
// Usually run through run.mjs, which takes the originals from a git ref.
//
// A pair passes when the port, with its TypeScript types erased by Node's
// module.stripTypeScriptTypes (mode "strip": erasable syntax only), parses to the
// same normalised ESTree as the original (also type-stripped when it is TypeScript). Normalisation ignores:
//   * positions, comments, whitespace, parentheses, semicolons, quote style and
//     numeric/string raw spellings (values are compared instead);
//   * identifier-vs-string spelling of non-computed property keys ({'a':1} == {a:1});
//   * JSX is compiled to calls, and text children are compared joined;
//   * module specifiers, which are compared as canonical module ids: relative
//     specifiers are resolved against each file's own location (bare and
//     root-absolute specifiers are compared verbatim unless the map's `served` names
//     their URL prefix), the extension (.js/.mjs/.jsx/.ts/.mts/.tsx) is dropped, and
//     the original id is passed through the map (exact entries first, then longest
//     prefix) before comparing.
// Declared literal rewrites (--literals: {portPath: [[from, to], ...]}) are applied to the
// original's string literals, template chunks and regular expressions before comparing:
// path strings that are not specifiers but must follow a rename (code evaluated in a page,
// a file a test reads). Each declared rewrite must apply at least once, so a stale or wrong
// declaration fails instead of hiding a difference.
// Anything else — a changed operator, a reordered statement, an added guard, a
// renamed binding, an import of a type that survives stripping — is reported with
// the first differing AST path and both source lines.
import {readFileSync} from 'node:fs'
import {dirname, extname, resolve, relative, posix} from 'node:path'
import {createRequire, stripTypeScriptTypes} from 'node:module'
import process from 'node:process'

process.removeAllListeners('warning') // stripTypeScriptTypes is "experimental" on some Node lines
const require = createRequire(import.meta.url)
const acorn = require('acorn')
// The engine package already depends on esbuild; TypeScript 7 has no JavaScript API.
const esbuild = createRequire(new URL('../../packages/engine/package.json', import.meta.url))('esbuild')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : fallback
}
const flag = name => {
  const i = args.indexOf(name)
  if (i >= 0) {
    args.splice(i, 1)
    return true
  }
  return false
}
const mapFile = opt('--map'),
  pairsFile = opt('--pairs'),
  literalsFile = opt('--literals')
const origRoot = resolve(opt('--orig-root', '.')),
  portRoot = resolve(opt('--port-root', '.'))
const asJson = flag('--json')
const map = mapFile ? JSON.parse(readFileSync(mapFile, 'utf8')) : {}
const exact = map.modules ?? {},
  prefixes = Object.entries(map.prefixes ?? {}).sort((a, b) => b[0].length - a[0].length)
// URL prefixes a dev server maps to repository folders: {"/src/": "packages/engine/src/"}.
const served = Object.entries(map.served ?? {}).sort((a, b) => b[0].length - a[0].length)
const literals = literalsFile ? JSON.parse(readFileSync(literalsFile, 'utf8')) : {}

const EXT = /\.(?:[mc]?[jt]sx?)$/
function canonical(spec, file, root, side) {
  if (typeof spec !== 'string') return spec
  const [path, query] = spec.split('?')
  // Bare packages and root-absolute URLs ('/src/x.js', served by the dev server from
  // its own root, not this repository's) are compared verbatim, unless the map says
  // which repository folder serves the URL prefix.
  const server = path.startsWith('/') && served.find(([prefix]) => path.startsWith(prefix))
  if (!path.startsWith('.') && !server) return spec
  let id = server
    ? (server[1] + path.slice(server[0].length)).replace(EXT, '')
    : relative(root, resolve(dirname(file), path))
        .split('\\')
        .join('/')
        .replace(EXT, '')
  if (side === 'orig') {
    if (exact[id]) id = exact[id]
    else
      for (const [from, to] of prefixes)
        if (id.startsWith(from)) {
          id = to + id.slice(from.length)
          break
        }
  }
  return 'module:' + posix.normalize(id) + (query ? '?' + query : '')
}

// JSX is compiled to calls. A formatter may split one line of text into
// several children ("a b" -> "a", " ", "b"), which render the same text, so neighbouring
// string children are joined and a single child is the same as a list of one.
function compileJsx(code, file) {
  return esbuild.transformSync(code, {
    loader: extname(file).slice(1),
    jsx: 'automatic',
    target: 'esnext',
    // Keep imports that only types use, so the two sides are treated alike.
    tsconfigRaw: {compilerOptions: {verbatimModuleSyntax: true}},
  }).code
}
const isJsxCall = node =>
  node.type === 'CallExpression' && node.callee.type === 'Identifier' && /^jsxs?$/.test(node.callee.name)
function joinText(children) {
  const out = []
  for (const child of children) {
    const last = out.at(-1)
    if (last?.type === 'Literal' && typeof last.value === 'string' && typeof child?.value === 'string')
      last.value += child.value
    else out.push(child?.type === 'Literal' ? {...child} : child)
  }
  return out
}

const DROP = new Set(['start', 'end', 'loc', 'range', 'raw', 'sourceType'])
/** The original's text with the declared literal rewrites applied (counted per rule). */
function rewrite(text, ctx) {
  if (!ctx.rules || typeof text !== 'string') return text
  for (const rule of ctx.rules) {
    if (!text.includes(rule.from)) continue
    text = text.split(rule.from).join(rule.to)
    rule.applied++
  }
  return text
}
function normalise(node, ctx) {
  if (Array.isArray(node)) return node.map(n => normalise(n, ctx))
  if (!node || typeof node !== 'object') return node
  if (node.type === 'Literal') {
    if (node.regex) return {type: 'Literal', regex: rewrite(node.regex.pattern, ctx) + '/' + node.regex.flags}
    if (node.bigint !== undefined) return {type: 'Literal', bigint: node.bigint}
    return {type: 'Literal', value: rewrite(node.value, ctx)}
  }
  if (node.type === 'TemplateElement')
    return {type: 'TemplateElement', cooked: rewrite(node.value.cooked, ctx), tail: node.tail}
  // Whether jsx or jsxs is imported only follows from the number of children.
  if (ctx.jsx && node.type === 'ImportDeclaration' && node.source.value === 'react/jsx-runtime')
    node.specifiers = node.specifiers.filter(s => !/^jsxs?$/.test(s.imported?.name))
  if (ctx.jsx && isJsxCall(node)) {
    node.callee.name = 'jsx'
    const children = node.arguments[1]?.properties?.find(p => !p.computed && p.key?.name === 'children')
    if (children) {
      const list = children.value.type === 'ArrayExpression' ? children.value.elements : [children.value]
      children.value = {type: 'ArrayExpression', elements: joinText(list)}
    }
  }
  const out = {}
  for (const key of Object.keys(node).sort()) {
    if (DROP.has(key)) continue
    let v = node[key]
    // property-like keys: identifier and string spellings are the same key
    if (
      key === 'key' &&
      !node.computed &&
      v &&
      (v.type === 'Identifier' || (v.type === 'Literal' && typeof v.value === 'string'))
    ) {
      out.key = {type: 'Key', name: v.type === 'Identifier' ? v.name : v.value}
      continue
    }
    if (
      (key === 'imported' || key === 'exported' || (key === 'local' && node.type === 'ExportSpecifier')) &&
      v &&
      (v.type === 'Identifier' || v.type === 'Literal')
    ) {
      out[key] = {type: 'Key', name: v.type === 'Identifier' ? v.name : v.value}
      continue
    }
    if (
      key === 'source' &&
      /^(Import|ExportNamed|ExportAll)Declaration$|^ImportExpression$/.test(node.type) &&
      v?.type === 'Literal'
    ) {
      out.source = {type: 'Specifier', id: canonical(v.value, ctx.file, ctx.root, ctx.side)}
      continue
    }
    // new URL('./x.js', import.meta.url) and new Worker(new URL(...))
    if (
      key === 'arguments' &&
      node.type === 'NewExpression' &&
      node.callee?.name === 'URL' &&
      v?.[0]?.type === 'Literal' &&
      v[1]?.type === 'MemberExpression' &&
      v[1].object?.type === 'MetaProperty'
    ) {
      out.arguments = [
        {type: 'Specifier', id: canonical(v[0].value, ctx.file, ctx.root, ctx.side)},
        normalise(v[1], ctx),
      ]
      continue
    }
    out[key] = normalise(v, ctx)
  }
  return out
}

// `;[a,b]=[b,a]` (formatters without semicolons) adds EmptyStatements to statement
// lists; they carry no semantics there. An empty `if (x);` body is kept.
function dropEmpty(node) {
  if (Array.isArray(node)) {
    node.forEach(dropEmpty)
    return node
  }
  if (!node || typeof node !== 'object') return node
  for (const key of ['body', 'consequent'])
    if (Array.isArray(node[key])) node[key] = node[key].filter(n => n?.type !== 'EmptyStatement')
  for (const key in node) if (key !== 'loc' && node[key] && typeof node[key] === 'object') dropEmpty(node[key])
  return node
}
function parse(code) {
  return dropEmpty(
    acorn.parse(code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowHashBang: true,
      allowAwaitOutsideFunction: true,
      locations: true,
    }),
  )
}

// walk two raw ASTs in parallel to locate the first difference with line numbers
function firstDiff(a, b, na, nb, path = '$') {
  const ja = JSON.stringify(na),
    jb = JSON.stringify(nb)
  if (ja === jb) return null
  if (Array.isArray(na) && Array.isArray(nb)) {
    for (let i = 0; i < Math.max(na.length, nb.length); i++) {
      if (JSON.stringify(na[i]) !== JSON.stringify(nb[i])) {
        if (i >= na.length || i >= nb.length)
          return {
            path: path + '[' + i + ']',
            a: a?.[i] ?? a?.at?.(-1),
            b: b?.[i] ?? b?.at?.(-1),
            reason: na.length < nb.length ? 'port has extra node(s)' : 'port is missing node(s)',
          }
        return firstDiff(a[i], b[i], na[i], nb[i], path + '[' + i + ']') ?? {path, a, b}
      }
    }
  }
  if (na && nb && typeof na === 'object' && typeof nb === 'object' && !Array.isArray(na) && na.type === nb.type) {
    for (const k of new Set([...Object.keys(na), ...Object.keys(nb)])) {
      if (JSON.stringify(na[k]) !== JSON.stringify(nb[k])) {
        const sub =
          a && b && typeof a[k] === 'object' && typeof b[k] === 'object'
            ? firstDiff(a[k], b[k], na[k], nb[k], path + '.' + k)
            : null
        return (
          sub ?? {
            path: path + '.' + k,
            a,
            b,
            reason:
              'value differs: ' + JSON.stringify(na[k])?.slice(0, 80) + ' vs ' + JSON.stringify(nb[k])?.slice(0, 80),
          }
        )
      }
    }
  }
  return {path, a, b, reason: 'node differs: ' + (na?.type ?? typeof na) + ' vs ' + (nb?.type ?? typeof nb)}
}

export function checkPair(origPath, portPath, declared = []) {
  const origCode = readFileSync(origPath, 'utf8'),
    portCode = readFileSync(portPath, 'utf8')
  const jsx = /\.[jt]sx$/.test(portPath) || /\.[jt]sx$/.test(origPath)
  const toJs = (code, path) => {
    if (jsx) return compileJsx(code, path)
    return /\.[mc]?ts$/.test(path) ? stripTypeScriptTypes(code, {mode: 'strip'}) : code
  }
  let stripped, origJs
  try {
    stripped = toJs(portCode, portPath)
  } catch (e) {
    return {ok: false, orig: origPath, port: portPath, reason: 'port: ' + e.message.split('\n')[0]}
  }
  try {
    origJs = toJs(origCode, origPath)
  } catch (e) {
    return {ok: false, orig: origPath, port: portPath, reason: 'original: ' + e.message.split('\n')[0]}
  }
  let A, B
  try {
    A = parse(origJs)
  } catch (e) {
    return {ok: false, orig: origPath, reason: 'original does not parse: ' + e.message}
  }
  try {
    B = parse(stripped)
  } catch (e) {
    return {ok: false, port: portPath, reason: 'stripped port does not parse: ' + e.message}
  }
  const rules = declared.map(([from, to]) => ({from, to, applied: 0}))
  const na = normalise(A, {file: origPath, root: origRoot, side: 'orig', jsx, rules})
  const nb = normalise(B, {file: portPath, root: portRoot, side: 'port', jsx})
  const unused = rules.filter(rule => !rule.applied)
  if (unused.length)
    return {
      ok: false,
      orig: origPath,
      port: portPath,
      reason: 'declared literal rewrite did not apply: ' + unused.map(rule => JSON.stringify(rule.from)).join(', '),
    }
  const d = firstDiff(A, B, na, nb)
  // type-annotation metrics (cheap regex; the TS AST is not needed for a budget signal)
  const metrics = {
    origLines: origCode.split('\n').length,
    portLines: portCode.split('\n').length,
    any: (portCode.match(/:\s*any\b|<any>|as any\b|any\[\]/g) || []).length,
    asCasts: (portCode.match(/\bas\s+(?!const\b)[A-Za-z{[(]/g) || []).length,
    nonNull: (portCode.match(/[\w\])]!(?=[.[)\s,;]|$)/gm) || []).length,
    suppress: (portCode.match(/@ts-(ignore|expect-error|nocheck)/g) || []).length,
  }
  if (!d) return {ok: true, orig: origPath, port: portPath, metrics, ...(rules.length ? {literals: rules.length} : {})}
  const line = (code, node) =>
    node?.loc ? node.loc.start.line + ': ' + code.split('\n')[node.loc.start.line - 1].trim().slice(0, 140) : '?'
  return {
    ok: false,
    orig: origPath,
    port: portPath,
    path: d.path,
    reason: d.reason ?? 'AST differs',
    origLine: line(origJs, d.a),
    portLine: line(stripped, d.b),
    metrics,
  }
}

const pairs = pairsFile
  ? JSON.parse(readFileSync(pairsFile, 'utf8')).map(([o, p]) => [resolve(origRoot, o), resolve(portRoot, p)])
  : [[resolve(args[0]), resolve(args[1])]]
if (!pairs.length) {
  console.error('check-equivalence: no pairs to check')
  process.exit(1)
}
const rulesFor = port => literals[relative(portRoot, port).split('\\').join('/')] ?? []
const results = pairs.map(([o, p]) => checkPair(o, p, rulesFor(p)))
if (asJson) console.log(JSON.stringify(results, null, 1))
else
  for (const r of results) {
    const name = relative(portRoot, r.port ?? '') || r.orig
    if (r.ok) console.log('PASS', name, JSON.stringify(r.metrics))
    else
      console.log(
        'FAIL',
        name,
        '\n   ',
        r.reason,
        r.path ? '\n    at ' + r.path : '',
        r.origLine ? '\n    orig ' + r.origLine + '\n    port ' + r.portLine : '',
      )
  }
process.exitCode = results.every(r => r.ok) ? 0 : 1
