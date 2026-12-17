import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const here = fileURLToPath(new URL('.', import.meta.url))
const minVersion = '13.5'

async function buildIcon(work, resources) {
  const icons = join(work, 'Humanoit.iconset')
  const source = join(here, '../../public/humanoit.png')
  await mkdir(icons)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const icon = join(icons, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`)
      await run('/usr/bin/sips', ['-Z', String(size * scale), source, '--out', icon])
    }
  }
  await run('/usr/bin/iconutil', ['-c', 'icns', '-o', join(resources, 'Humanoit.icns'), icons])
}

// The shared packager supplies a self-contained, target-architecture Node runtime.
export async function buildMac({ stage, out, arch }) {
  if (arch !== 'arm64' && arch !== 'x64') throw new Error(`Unsupported macOS architecture: ${arch}`)
  if (process.platform !== 'darwin') throw new Error('Building the macOS companion requires a Mac with Xcode.')
  const cpu = arch === 'x64' ? 'x86_64' : arch
  const node = join(stage, 'bin/node')
  await access(node, constants.X_OK)
  await access(join(stage, 'companion/main.mjs'), constants.R_OK)
  await run('/usr/bin/lipo', [node, '-verify_arch', cpu])

  const zip = `humanoit-companion-macos-${arch}.zip`
  const work = await mkdtemp(join(out, '.macos-'))
  try {
    const app = join(work, 'Humanoit Companion.app')
    const contents = join(app, 'Contents')
    const resources = join(contents, 'Resources')
    const executable = join(contents, 'MacOS/HumanoitCompanion')
    await mkdir(join(contents, 'MacOS'), { recursive: true })
    await cp(stage, join(resources, 'runtime'), { recursive: true, verbatimSymlinks: true })
    await cp(join(here, 'Info.plist'), join(contents, 'Info.plist'))
    await buildIcon(work, resources)
    await run('/usr/bin/xcrun', [
      'swiftc', '-O', '-warnings-as-errors', '-swift-version', '6', '-target', `${cpu}-apple-macosx${minVersion}`,
      join(here, 'Launcher.swift'), '-o', executable,
    ])
    // Local builds only. Public releases need Developer ID signing and notarization.
    await run('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', app])
    await run('/usr/bin/codesign', ['--verify', '--strict', app])
    await run('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', app, join(work, zip)])
    await rename(join(work, zip), join(out, zip))
    return join(out, zip)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
