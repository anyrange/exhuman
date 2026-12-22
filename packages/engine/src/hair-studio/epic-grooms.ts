import catalog from '../../../setup/epic-grooms.json' with {type: 'json'}
import {groomIndex, fetchRuntime, runtimeURL} from '../epic/package-reader.ts'
import type {EpicArchive} from '../types/engine.ts'
import type {
  EpicCatalogEntry,
  EpicGroom,
  EpicGroomData,
  EpicGroomSettings,
  InstalledEpicGroom,
  RootBindHead,
} from '../types/hair.ts'

// Packaged hair is an optional part of the local character pack. Projects and
// user library copies store only the cut key and edits, never the original strands.
export const isEpicGroom = (cut: string | undefined): cut is keyof typeof catalog => Object.hasOwn(catalog, cut!)
const directory = 'epic/grooms/'
const loaded = new Map<string, EpicGroomData>()
const pending = new Map<string, Promise<void>>()

export function epicSettings(cut: string | undefined): EpicGroomSettings | undefined {
  if (!isEpicGroom(cut)) return
  const {width, hold} = catalog[cut]
  return {density: 20000, renderMode: 'strands', clump: 0, frizz: 0, width, hold, gloss: 32}
}

export async function installedGrooms(): Promise<InstalledEpicGroom[]> {
  if (!import.meta.env?.DEV && import.meta.env?.MODE !== 'web') return []
  const installed = await groomIndex()
  return Object.keys(catalog)
    .filter(key => installed.includes(key))
    .map(cut => ({
      ...(catalog as Record<string, EpicCatalogEntry>)[cut],
      cut,
      id: 'epic:' + cut,
      thumb: runtimeURL(directory + cut + '.jpg'),
    }))
}

export function decodeEpicGroom(bytes: ArrayBuffer): EpicGroomData {
  // Little-endian, 24 xyz stations in portrait metres per curve, followed
  // by guide IDs, 8-bit widths and 3 vertex IDs + 3 weights per root.
  const n = 20000,
    g = 480,
    steps = 24,
    stride = 3 * steps
  const linksAt = (n + g) * stride * 4,
    widthsAt = linksAt + n * 2
  const rootsAt = widthsAt + n * steps
  if (bytes.byteLength !== rootsAt + (n + g) * 12) throw Error('Invalid local MetaHuman groom size.')
  const fibers = new Float32Array(bytes, 0, n * stride)
  const src = new Float32Array(bytes, fibers.byteLength, g * stride)
  const links = new Uint16Array(bytes, linksAt, n)
  const widths = new Uint8Array(bytes, widthsAt, n * steps)
  const anchors = new Uint16Array(bytes, rootsAt)
  for (let i = 0; i < anchors.length; i += 6) {
    const sum = anchors[i + 3] + anchors[i + 4] + anchors[i + 5]
    if (Math.abs(sum - 65535) > 1 || Math.max(anchors[i], anchors[i + 1], anchors[i + 2]) >= 24049)
      throw Error('Invalid local MetaHuman root binding.')
  }
  if (links.some(i => i >= g) || [src, fibers].some(row => row.some(x => !(Math.abs(x) < 3))))
    throw Error('Invalid local MetaHuman groom geometry.')
  return {src, fibers, links, widths, anchors}
}

// Keep the follicle on its authored scalp triangle, especially behind ears
// and at the nape where a radial ray can hit a different surface.
export function bindEpicRoots(
  base: Pick<EpicGroomData, 'anchors'>,
  body: Pick<EpicArchive, 'anchor'>,
  offset = 0,
): (out: Float32Array, head?: RootBindHead | null) => void {
  const a = base.anchors
  return (out, head) => {
    const skin = head?.anchor ?? body.anchor
    for (let i = 0, k = offset * 6; i < out.length; i += 3, k += 6) {
      const x = 3 * a[k],
        y = 3 * a[k + 1],
        z = 3 * a[k + 2]
      const l = a[k + 3],
        m = a[k + 4],
        r = a[k + 5]
      for (let d = 0; d < 3; d++) out[i + d] = (l * skin[x + d] + m * skin[y + d] + r * skin[z + d]) / (l + m + r)
    }
  }
}

export async function prepareEpicGroom(cut: string | undefined): Promise<void> {
  if (!isEpicGroom(cut) || loaded.has(cut)) return
  if (!pending.has(cut)) {
    const request = fetchRuntime(directory + cut + '.bin')
      .then(async response => {
        if (!response.ok || !response.headers.get('content-type')?.startsWith('application/octet-stream'))
          throw Error('Install ' + catalog[cut].name + ' in the local MetaHuman pack to open this hairstyle.')
        loaded.set(cut, decodeEpicGroom(await response.arrayBuffer()))
      })
      .finally(() => pending.delete(cut))
    pending.set(cut, request)
  }
  return pending.get(cut)
}

export function epicGroom(cut: string): EpicGroom {
  if (!loaded.has(cut)) throw Error('The local hairstyle is not loaded.')
  return {...loaded.get(cut)!, cut, closeCrop: cut === 'Hair_S_Casual'}
}
