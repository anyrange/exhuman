import {mkdtemp, readdir, readFile, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {zipSync} from 'fflate'

// The shared packager verifies the download. Check the staged executable, too,
// so an accidental cross-architecture copy fails before publishing a ZIP.
function checkRuntime(node, arch) {
  const pe = node.length >= 64 && node.readUInt16LE() === 0x5a4d ? node.readUInt32LE(0x3c) : 0
  if (!pe || pe + 6 > node.length || node.readUInt32LE(pe) !== 0x4550 ||
      node.readUInt16LE(pe + 4) !== (arch === 'x64' ? 0x8664 : 0xaa64)) {
    throw new Error(`Expected a Windows ${arch} executable at bin/node.exe`)
  }
}

export async function buildWindows({stage, out, arch}) {
  if (arch !== 'x64' && arch !== 'arm64') throw new Error(`Unsupported Windows architecture: ${arch}`)
  const files = Object.create(null)
  const seen = new Set()
  function add(name, data) {
    const key = name.toLowerCase()
    if (seen.has(key)) throw new Error(`Duplicate Windows archive path: ${name}`)
    seen.add(key)
    files[name] = data
  }
  async function collect(dir, prefix = '') {
    for (const entry of await readdir(dir, {withFileTypes: true})) {
      const path = join(dir, entry.name)
      const name = prefix + entry.name
      if (/[<>:"\\|?*]|[. ]$/.test(entry.name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(entry.name)) {
        throw new Error(`Invalid Windows archive path: ${name}`)
      }
      if (entry.isDirectory()) await collect(path, name + '/')
      else if (entry.isFile()) add(name, await readFile(path))
      else throw new Error(`Expected a regular file or directory: ${name}`)
    }
  }
  await collect(stage)
  for (const name of ['bin/node.exe', 'companion/main.mjs', 'companion/native.mjs', 'scripts/cloth-bake/solve.py', 'scripts/cloth-bake/garment.py']) {
    if (!files[name]?.length) throw new Error(`Missing staged file: ${name}`)
  }
  checkRuntime(files['bin/node.exe'], arch)
  add('companion/windows/setup.mjs', await readFile(new URL('setup.mjs', import.meta.url)))
  for (const name of ['Start Humanoit Companion.cmd', 'Set Up Cloth Baking.cmd', 'README.txt']) {
    const text = await readFile(new URL(name, import.meta.url), 'utf8')
    add(name, Buffer.from(text.replace(/\r?\n/g, '\r\n')))
  }
  const zip = `humanoit-companion-windows-${arch}.zip`
  const work = await mkdtemp(join(out, '.windows-'))
  try {
    await writeFile(join(work, zip), zipSync({'Humanoit Companion': files}, {level: 6}))
    await rename(join(work, zip), join(out, zip))
    return join(out, zip)
  } finally {
    await rm(work, {recursive: true, force: true})
  }
}
