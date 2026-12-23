// Check exactly what the source snapshot and static builds
// can expose. This guards known bytes and paths. It cannot establish rights.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import {dirname, join, relative, resolve} from 'node:path'
import {entries, managed} from '../packages/setup/package-catalog.ts'
import retiredHair from './audit/retired-safe-hair.json' with {type: 'json'}

const sha = (bytes, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex')
const unsafe = new Set(),
  sourceHashes = new Map()
const targets = [
  ...entries.flatMap(([, f]) => (f.legacy ? [f, f.legacy] : [f])),
  ...Object.values(managed),
  ...retiredHair.inputs,
]
// Include publisher inputs, compiled derivatives, old encodings and private
// generated C++ inputs. Very short stubs such as a lone newline carry no
// useful identity. GitDependencies stores SHA-1 of the raw payload, whereas
// a source repository Git ID includes an object header.
for (const file of [
  'packages/setup/character-pins.json',
  'packages/setup/character-grooms/decoder-pins.json',
  'packages/setup/character/provenance.json',
]) {
  if (!existsSync(file)) continue
  const record = JSON.parse(regular(file))
  for (const item of Object.values(record.inputs ?? {})) {
    if (/(?:^|\/)(?:license|notice)(?:\.|$)/i.test(item.path)) continue
    targets.push(item)
  }
}
const hashes = new Set(targets.filter(t => t.sha256 && (t.bytes === undefined || t.bytes >= 64)).map(t => t.sha256))
// Reject renamed historical binaries, private inputs and adapter sources too.
const retired = 'packages/setup/character/retired-hashes.json'
if (existsSync(retired)) {
  for (const digest of JSON.parse(regular(retired))) {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid retired file fingerprint.')
    hashes.add(digest)
  }
}
const dependencies = new Map()
for (const item of targets) {
  const digest = item.kind === 'gitdeps' ? item.sha1 : item.blob
  if (!digest || !item.bytes || item.bytes < 64) continue
  if (!dependencies.has(item.bytes)) dependencies.set(item.bytes, new Set())
  dependencies.get(item.bytes).add(digest)
}
// The engine's public/ folder is the only static source tree; its files need review.
const publicDir = 'packages/engine/public/'
const publicFiles = new Set(regular('scripts/audit/public-assets.txt').toString().trim().split(/\r?\n/))
const stale = new Set(
  entries.flatMap(([key]) => {
    if (key.startsWith('Runtime/')) return [publicDir + key.slice(8)]
    if (key.startsWith('Tables/') && key.endsWith('.json')) return ['packages/engine/src/' + key.slice(7)]
    return []
  }),
)
const privatePaths = [
  /(^|\/)(?:\.git|\.auth|PrivateAssets|Addons|Runtime\/(?:dna|head|epic|motion|posing|studio)|Tables)(\/|$)/i,
  /^(?:projects|backups?|private|references|research|studies|exports|renders)\//i,
  // exhuman state, goldens and outputs: EXH_HOME folders and anything rendered or exported from the character.
  /(^|\/)(?:\.exh-home|\.exhuman|goldens|renders|exports)(\/|$)/i,
  /(^|\/)(?:\.env(?:\..*)?|\.envrc|\.npmrc|\.netrc|api-keys\.json|credentials\.json|service-account[^/]*\.json|storageState\.json|Commit\.gitdeps\.xml)$/i,
  /\.(?:pem|key|p12|pfx|task|safetensors|ckpt|pt|pth|onnx|uasset|uexp|ubulk|npz|npy|obj|fmr|fmo|r8|dna|body|exhuman|humanoit|forma|ultrahuman|skin|ao|hair|data|pca|mesh|binary|glb|gltf|fbx|blend|rar|tar|gz|tgz|7z|zip)$/i,
  /stocking-(?:tears(?:-low)?|weave|folds)(?:-[\w-]+)?\.(?:bin|png|js)$|head\/tissue\/atlas\/mesh\.js$/i,
]
const forbidden = name => privatePaths.some(pattern => pattern.test(name)) || stale.has(name)

// The source distribution intentionally includes two AnyHair executables
// and a procedurally synthesized micro-normal. Review changes to these bytes.
const resources = new Map([
  ['studio/micro-normal.bin', '04368ec5ba46b942700e881e1890217f67e2bffd93efda89192f70ba9e0bb7f8'],
  ['hair-solver/mesh_to_groom.wasm', '74add5e476fb62733bdff0c3e9721c280858439fa4686fb19093a646721764df'],
  ['hair-solver/mesh_to_groom_64.wasm', 'ea489f48bccc491948b389d21606f03d69b3e46e3dce0e6dfa5b3e1a57b52ad2'],
])
// The face finder of `match`: the model and runtime of Google's @mediapipe/face_mesh 0.4.1633559619, published on
// npm under Apache 2.0 and byte for byte as published there. Any other bytes under these names are refused.
const faceFinder = new Set([
  'dbe5905c582c0462cdaea17e7e6ecea92edaa8cccc515c5e2e7291f2cbb5fb99', // face_mesh_solution_packed_assets.data
  'fb9e9cfe8b83a914e40eab2efd3b0d92a61f82a7c968589f223ab2a7e331d314', // face_mesh_solution_simd_wasm_bin.wasm
])
const isFaceFinder = (asset, bytes) =>
  /^assets\/face_mesh_solution_[\w.-]+\.(?:data|wasm)$/.test(asset) && faceFinder.has(sha(bytes))
// The locked meshoptimizer JavaScript embeds WASM in chunks. Match those
// exact fragments instead of exempting every bundle that contains one.
const fragments = text => text.match(/[A-Za-z0-9+/_-]{96,}/g) ?? []
const meshopt = new Set(
  ['clusterizer', 'decoder', 'encoder', 'simplifier'].flatMap(part =>
    fragments(
      readFileSync(
        new URL('../packages/engine/node_modules/meshoptimizer/meshopt_' + part + '.js', import.meta.url),
        'utf8',
      ),
    ),
  ),
)
function inspect(name, bytes, asset) {
  const hash = sha(bytes)
  if (hashes.has(hash) || dependencies.get(bytes.length)?.has(sha(bytes, 'sha1')))
    unsafe.add('Private package content · ' + name)
  if (asset && publicFiles.has(asset)) {
    const expected = sourceHashes.get(publicDir + asset) ?? resources.get(asset)
    if (expected && expected !== hash) unsafe.add('Changed public asset · ' + name)
    if (resources.has(asset) || /\.(?:png|webp|jpg)$/i.test(asset)) return hash
  }
  if (
    /^(?:packages\/engine|apps\/web)\/dist\/assets\/[^/]+\.woff2?$/.test(name) &&
    /^wO(?:FF|F2)$/.test(bytes.toString('ascii', 0, 4))
  )
    return hash
  if (bytes.includes(0) || /\.(?:bin|wasm|exe|dylib|dll|png|webp|jpe?g|tiff?|psd|dng|mp4|mov|wav|mp3)$/i.test(name))
    unsafe.add('Unreviewed binary · ' + name)
  else {
    const text = bytes.toString()
    const encoded = fragments(text).filter(chunk => !meshopt.has(chunk))
    if (encoded.some(chunk => chunk.length >= 2048) || encoded.reduce((total, part) => total + part.length, 0) > 8192)
      unsafe.add('Review embedded binary · ' + name)
    if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/.test(text)) unsafe.add('Private key · ' + name)
  }
  return hash
}

const git = (...args) =>
  execFileSync('git', args, {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024})
    .split('\0')
    .filter(Boolean)
// Installed dependencies and build output never count as source, at any depth.
// Inside a build every file ships, so nothing there is skipped.
const notSource = new Set(['.git', 'dist', 'node_modules', 'output'])
function walk(dir, skip = new Set()) {
  return readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    if (skip.has(entry.name)) return []
    const path = dir === '.' ? entry.name : dir + '/' + entry.name
    return entry.isDirectory() ? walk(path, skip) : [path]
  })
}
function regular(path) {
  const file = lstatSync(path)
  if (!file.isFile() || realpathSync(path) !== resolve(path)) throw Error('Unexpected link or special file · ' + path)
  if (file.size > 16 * 1024 * 1024) throw Error('Review oversized asset · ' + path)
  return readFileSync(path)
}
const checkout = existsSync('.git')
const source = checkout
  ? git('ls-files', '-co', '--exclude-standard', '-z').filter(p => lstatSync(p, {throwIfNoEntry: false}))
  : walk('.', notSource)
// A tracked file can reappear despite a private path in the repository's
// ignore rules. Keep the release check independent of personal Git settings.
const trackedIgnored = checkout
  ? new Set(git('ls-files', '-ci', '--exclude-per-directory=.gitignore', '-z'))
  : new Set()
// The pictures of the README and docs/ are the one exception to "no renders or screenshots of the character"
// (AGENTS.md): exactly the files listed by name in readme-images.txt, with exactly the listed bytes.
// Every other file in docs/images fails, whether Git ignores it or not.
const imageDir = 'docs/images/',
  imageList = 'scripts/audit/readme-images.txt'
const readmeImages = new Map(
  existsSync(imageList)
    ? regular(imageList)
        .toString()
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#'))
        .map(line => line.split(/\s+/))
    : [],
)
for (const [name, digest] of readmeImages)
  if (!/^[\w.-]+\.webp$/.test(name) || !/^[a-f0-9]{64}$/.test(digest ?? ''))
    throw Error('Invalid README image entry · ' + name)
const readmeImage = path => {
  const name = path.slice(imageDir.length)
  if (!readmeImages.has(name)) return unsafe.add('Unlisted README image · ' + path)
  if (sha(regular(path)) !== readmeImages.get(name)) unsafe.add('Changed README image · ' + path)
}
for (const path of source) {
  if (path.startsWith(imageDir)) {
    readmeImage(path)
    sourceHashes.set(path, sha(regular(path)))
    continue
  }
  const asset = path.startsWith(publicDir) ? path.slice(publicDir.length) : undefined
  if (forbidden(path) || trackedIgnored.has(path) || (asset && !publicFiles.has(asset))) unsafe.add(path)
  sourceHashes.set(path, inspect(path, regular(path), asset))
}
for (const asset of publicFiles)
  if (!sourceHashes.has(publicDir + asset)) unsafe.add('Missing public source · ' + asset)
if (existsSync(imageDir)) for (const path of walk(imageDir.slice(0, -1))) if (!sourceHashes.has(path)) readmeImage(path)
for (const name of readmeImages.keys())
  if (!existsSync(imageDir + name)) unsafe.add('Missing README image · ' + imageDir + name)
console.log('Working tree · ' + source.length + ' candidate files')

// `--package` checks the staged npm package (scripts/pack.mjs writes it) file by file instead of the
// builds in place: a copy of a source or build file is audited under the path it came from.
const packed = 'packages/npm/dist'
const builtFile = /^(?:index\.html|favicon\.svg|theme\.js|assets\/[^/]+\.(?:js|css|woff2?|wasm))$/
const builds = process.argv.includes('--source-only') ? [] : ['packages/engine/dist', 'apps/web/dist']
for (const root of builds) {
  if (!existsSync(root)) {
    // A snapshot copies the source only, so it has no use for a build.
    if (process.argv[2] !== 'snapshot')
      unsafe.add('Missing build · ' + root + ' (run vp run build, or pass --source-only)')
    continue
  }
  if (realpathSync(root) !== resolve(root)) throw Error('Unexpected build link · ' + root)
  const list = walk(root)
  for (const path of list) {
    const asset = path.slice(root.length + 1)
    if (root === 'packages/engine/dist' && isFaceFinder(asset, regular(path))) continue
    if (forbidden(path)) unsafe.add(path)
    if (!publicFiles.has(asset) && !builtFile.test(asset)) unsafe.add('Unlisted build file · ' + path)
    inspect(path, regular(path), asset)
  }
  console.log(root + ' · ' + list.length + ' files')
}
if (process.argv.includes('--package')) {
  if (!existsSync(packed)) unsafe.add('Missing package · ' + packed + ' (run node scripts/pack.mjs)')
  else {
    const list = walk(packed)
    for (const path of list) {
      const origin = path.slice(packed.length + 1),
        built = builds.find(root => origin.startsWith(root + '/'))
      const asset = origin.startsWith(publicDir)
        ? origin.slice(publicDir.length)
        : built && origin.slice(built.length + 1)
      if (built === 'packages/engine/dist' && isFaceFinder(asset, regular(path))) continue
      if (forbidden(origin)) unsafe.add(path)
      // Sources are listed in Git, as the TypeScript they were stripped from; builds are checked by name.
      const known = built
        ? publicFiles.has(asset) || builtFile.test(asset)
        : sourceHashes.has(origin) || sourceHashes.has(origin.replace(/\.js$/, '.ts'))
      if (!known) unsafe.add('Unlisted package file · ' + path)
      inspect(origin, regular(path), asset)
    }
    console.log(packed + ' · ' + list.length + ' files')
  }
}
// Direct tree references (for example, editor checkpoints) have no commit
// and so are invisible to git log. Keep those warnings separate from what
// someone would share by publishing the branch.
const historical = checkout
  ? new Set(git('log', '--all', '--no-renames', '--format=', '--name-only', '-z').filter(forbidden))
  : new Set()
const checkpointPaths = new Set()
if (checkout) {
  const refs = git('for-each-ref', '--format=%(objecttype) %(objectname)').join('').split('\n')
  const trees = new Set(refs.filter(row => row.startsWith('tree ')).map(row => row.slice(5)))
  for (const tree of trees) {
    for (const path of git('ls-tree', '-rz', '--name-only', tree))
      if (forbidden(path) && !historical.has(path)) checkpointPaths.add(path)
  }
}
if (checkpointPaths.size) {
  console.warn(
    'Local Git tree references contain ' +
      checkpointPaths.size +
      ' additional private paths. Exclude Git metadata from the source copy.',
  )
  if (process.argv.includes('--history')) for (const path of checkpointPaths) unsafe.add('Local tree · ' + path)
}
if (historical.size) {
  console.warn('Existing history contains ' + historical.size + ' private asset paths. Do not publish this history.')
  if (process.argv.includes('--history')) for (const path of historical) unsafe.add('History · ' + path)
}
if (unsafe.size) {
  console.error([...unsafe].join('\n'))
  throw Error('Package audit failed.')
}
console.log('No catalogued private assets found. Source provenance and export terms still need review.')
if (process.argv[2] === 'snapshot') {
  mkdirSync('output', {recursive: true})
  if (realpathSync('output') !== resolve('output')) throw Error('Unexpected output link.')
  const target = mkdtempSync(resolve('output', 'source-'))
  try {
    for (const path of source) {
      const dest = join(target, path)
      mkdirSync(dirname(dest), {recursive: true})
      copyFileSync(path, dest, constants.COPYFILE_EXCL)
      if (sha(regular(dest)) !== sourceHashes.get(path)) throw Error('Source changed during snapshot · ' + path)
    }
  } catch (e) {
    rmSync(target, {recursive: true, force: true})
    throw e
  }
  console.log('History-free review copy · ' + relative('.', target))
}
