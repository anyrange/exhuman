import {unzipSync} from 'fflate'
import type {Unzipped} from 'fflate'
import type {ProjectDocument} from '../types/state.ts'

const limit = 256e6
const extensions = /\.(exhuman|humanoit|ultrahuman|forma)$/i
const problem = (status: number, message: string): Error & {status: number} => Object.assign(Error(message), {status})
const conflict = () => problem(409, 'The project changed on disk. Reopen it or save a copy with a different name.')
function valid(file: unknown): boolean {
  return (
    typeof file === 'string' &&
    extensions.test(file) &&
    file.trim() === file &&
    !file.startsWith('.') &&
    !/[\x00-\x1f\x7f<>:"/\\|?*]/.test(file) &&
    new TextEncoder().encode(file).length <= 255 &&
    !/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(file)
  )
}
function thumbnail(bytes: Unzipped): Uint8Array | undefined {
  const jpg = bytes['thumbnail.jpg']
  if (jpg && (jpg.length > 512000 || jpg[0] !== 255 || jpg[1] !== 216)) throw problem(400, 'Invalid project thumbnail.')
  return jpg
}

// A failed or incomplete transfer must never replace a working project.
// Match the archive budgets and attachment checks in src/app/storage.js.
async function validate(bytes: Uint8Array, digest: (bytes: Uint8Array) => Promise<string>): Promise<boolean> {
  try {
    const limits: Record<string, number> = {
      'project.json': 2.7e6,
      'faces.json': 48e6,
      'wardrobe.json': 32e6,
      'lips.json': 25e6,
      'thumbnail.jpg': 512000,
    }
    let total = 0
    const seen = new Set()
    const files = unzipSync(bytes, {
      filter: ({name, originalSize}) => {
        total += originalSize
        if (seen.has(name) || seen.size >= 256 || total > 350e6) throw Error()
        seen.add(name)
        if (Object.hasOwn(limits, name)) {
          if (originalSize > limits[name]) throw Error()
        } else if (!/^assets\/[0-9a-f]{64}$/.test(name)) throw Error()
        return true
      },
    })
    const doc: Partial<ProjectDocument> = JSON.parse(new TextDecoder().decode(files['project.json']))
    if (!doc.preset && !doc.targets) throw Error()
    for (const [file, key] of [
      ['faces.json', 'faceLibraryHash'],
      ['lips.json', 'lipLibraryHash'],
      ['wardrobe.json', 'wardrobeHash'],
    ] as const) {
      if ((files[file] || doc[key] !== undefined) && (await digest(files[file])) !== doc[key]) throw Error()
    }
    for (const {id} of Object.values(doc.attachments || {})) {
      if (!/^[0-9a-f]{64}$/.test(id) || (await digest(files['assets/' + id])) !== id) throw Error()
    }
    return !!thumbnail(files)
  } catch {
    throw problem(400, 'The project bundle is incomplete or invalid. Nothing was saved.')
  }
}

export {valid, validate, thumbnail, limit, extensions, problem, conflict}
