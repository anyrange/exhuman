// Finds module specifiers and string literals in JavaScript, TypeScript, JSX and HTML
// with real parsers (acorn after Node's own type stripping; esbuild for JSX), and
// returns them with their exact source ranges so callers can rewrite them in place.
//
// A specifier is a string that names a module or a file next to the code:
//   import/export ... from 'x'           (static, re-export)
//   import('x')                          (dynamic, string or plain template)
//   new URL('x', import.meta.url)        (workers, wasm, files read by tests)
//   import.meta.resolve('x')
//   <script src="x">                     (HTML)
// Every other string literal, template chunk and regular expression is returned as a `string` so callers
// can see paths that code builds or evaluates (for example `import('/src/x.js')`
// inside a string that is evaluated in a page).
import {readFileSync} from 'node:fs'
import {createRequire, stripTypeScriptTypes} from 'node:module'
import {extname} from 'node:path'

process.removeAllListeners('warning') // stripTypeScriptTypes is "experimental" on some Node lines
const require = createRequire(import.meta.url)
const acorn = require('acorn')
const esbuild = createRequire(new URL('../../packages/engine/package.json', import.meta.url))('esbuild')

export const CODE = /\.(?:[mc]?[jt]s|[jt]sx)$/

const isMetaUrl = node =>
  node?.type === 'MemberExpression' &&
  node.object?.type === 'MetaProperty' &&
  node.object.meta?.name === 'import' &&
  node.property?.name === 'url'
const isMetaResolve = node =>
  node?.type === 'MemberExpression' && node.object?.type === 'MetaProperty' && node.property?.name === 'resolve'

/** A string node: a string Literal, or a template literal without expressions. */
function stringOf(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string')
    return {value: node.value, start: node.start, end: node.end}
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
    const quasi = node.quasis[0]
    return {value: quasi.value.cooked, start: node.start, end: node.end}
  }
  return null
}

function walk(node, visit, parent) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, parent)
    return
  }
  if (typeof node.type !== 'string') return
  visit(node, parent)
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue
    const child = node[key]
    if (child && typeof child === 'object') walk(child, visit, node)
  }
}

function parse(code, sourceType = 'module') {
  return acorn.parse(code, {
    ecmaVersion: 'latest',
    sourceType,
    allowHashBang: true,
    allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: sourceType === 'script',
  })
}

/** Specifiers and strings of plain JavaScript (positions are offsets into `code`). */
function scanJs(code, offset = 0) {
  let ast
  try {
    ast = parse(code)
  } catch (error) {
    try {
      ast = parse(code, 'script')
    } catch {
      throw error
    }
  }
  const specifiers = []
  const used = new Set()
  const add = (kind, node) => {
    const string = stringOf(node)
    if (!string) return
    used.add(node.start)
    specifiers.push({kind, ...string, start: string.start + offset, end: string.end + offset})
  }
  walk(ast, node => {
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
        if (node.source) add('static', node.source)
        break
      case 'ImportExpression':
        add('dynamic', node.source)
        break
      case 'NewExpression':
        if (node.callee?.name === 'URL' && isMetaUrl(node.arguments[1])) add('url', node.arguments[0])
        break
      case 'CallExpression':
        if (isMetaResolve(node.callee)) add('resolve', node.arguments[0])
        break
    }
  })
  const strings = []
  walk(ast, node => {
    if (used.has(node.start) && (node.type === 'Literal' || node.type === 'TemplateLiteral')) return
    // A regular expression can name a file too (a test matching source text); its value is
    // the pattern without escapes so path tokens show.
    if (node.type === 'Literal' && node.regex)
      strings.push({
        kind: 'regex',
        value: node.regex.pattern.replace(/\\(.)/g, '$1'),
        start: node.start + offset,
        end: node.end + offset,
      })
    if (node.type === 'Literal' && typeof node.value === 'string')
      strings.push({kind: 'string', value: node.value, start: node.start + offset, end: node.end + offset})
    if (node.type === 'TemplateElement' && !used.has(node.start))
      strings.push({
        kind: 'template',
        value: node.value.cooked ?? '',
        start: node.start + offset,
        end: node.end + offset,
      })
  })
  // A template literal used as a specifier covers its single quasi.
  return {specifiers, strings: strings.filter(s => !specifiers.some(p => s.start >= p.start && s.end <= p.end))}
}

/** JSX cannot be parsed by acorn: list the specifiers from esbuild's output, then find each one in the source. */
function scanJsx(code, file) {
  const out = esbuild.transformSync(code, {
    loader: extname(file).slice(1),
    jsx: 'automatic',
    format: 'esm',
    target: 'esnext',
    tsconfigRaw: {compilerOptions: {verbatimModuleSyntax: true}},
  }).code
  const compiled = scanJs(out)
  const specifiers = []
  const values = compiled.specifiers.filter(s => s.kind !== 'url').map(s => s.value)
  const injected = new Set(['react/jsx-runtime'])
  for (const value of new Set(values)) {
    if (injected.has(value) && !code.includes(value)) continue
    const quoted = new RegExp(
      `(?:\\bfrom|\\bimport\\s*\\(?)\\s*(['"])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`,
      'g',
    )
    const found = [...code.matchAll(quoted)]
    const expected = values.filter(v => v === value).length
    // More occurrences than esbuild kept are `import type` lines, which name modules too.
    if (found.length < expected)
      throw new Error(
        `${file}: found ${found.length} source occurrence(s) of specifier '${value}', expected ${expected}`,
      )
    for (const match of found) {
      const start = match.index + match[0].length - value.length - 2
      specifiers.push({kind: 'static', value, start, end: start + value.length + 2})
    }
  }
  if (compiled.specifiers.some(s => s.kind === 'url'))
    throw new Error(`${file}: new URL(..., import.meta.url) in JSX is not supported by this scanner`)
  return {specifiers, strings: []}
}

/** <script src> attributes and inline module scripts. */
function scanHtml(code) {
  const specifiers = []
  const strings = []
  for (const match of code.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [whole, attrs, body] = match
    const src = /\bsrc\s*=\s*(["'])([^"']*)\1/i.exec(attrs)
    if (src) {
      const start = match.index + '<script'.length + src.index + src[0].indexOf(src[1])
      specifiers.push({kind: 'script', value: src[2], start, end: start + src[2].length + 2})
    } else if (/\btype\s*=\s*["']?module/i.test(attrs) && body.trim()) {
      const offset = match.index + whole.indexOf('>') + 1
      const inner = scanJs(body, offset)
      specifiers.push(...inner.specifiers)
      strings.push(...inner.strings)
    }
  }
  return {specifiers, strings}
}

/** Everything in one file. `code` defaults to the file's contents. */
export function scan(file, code = readFileSync(file, 'utf8')) {
  const ext = extname(file)
  if (ext === '.html') return scanHtml(code)
  if (ext === '.jsx' || ext === '.tsx') return scanJsx(code, file)
  if (/^\.[mc]?ts$/.test(ext)) {
    // Strip mode replaces types with blanks, so offsets stay those of the source.
    const js = stripTypeScriptTypes(code, {mode: 'strip'})
    if (js.length !== code.length) throw new Error(`${file}: type stripping moved offsets`)
    return scanJs(js)
  }
  return scanJs(code)
}
