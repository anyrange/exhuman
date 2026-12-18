import {contentFiles, libraryItems, libraryRoute, libraryStatusRoute} from '../../../setup/content-catalog.mjs'
import files from '../../../setup/pack-files.json' with {type: 'json'}
import {digest} from './digest.ts'
import {matchesHash, supportsPackageRoute} from '../../../setup/package-catalog.mjs'
import {currentCompanion, localFetch} from './companion.ts'
import {web} from './host.ts'
import type {ViteImportMeta} from './host.ts'

/** Whether the local content library can be used, and its install state. */
type LibrarySupport = 'supported' | 'offline' | 'upgrade'
/** A content catalog item (setup/content-catalog.mjs `libraryItems`). */
interface LibraryItem {
  revision: string
  bytes: number
}

// Check only the local installation. Unsupported routes on older services
// must never be probed, even when a package is missing from a saved project.
export function librarySupport(client = currentCompanion()): LibrarySupport {
  if (!web) return 'supported'
  if (!client?.connected) return 'offline'
  return supportsPackageRoute(libraryStatusRoute, client.services.packages) ? 'supported' : 'upgrade'
}

export async function libraryStatus(
  item: LibraryItem,
  signal?: AbortSignal,
): Promise<Exclude<LibrarySupport, 'supported'> | 'missing' | 'installed'> {
  const support = librarySupport()
  if (support !== 'supported') return support
  const result = await localFetch(
    'packages',
    libraryStatusRoute,
    {
      signal,
      cache: 'no-store',
      headers: {'X-Humanoit': item.revision},
    },
    {interactive: false},
  )
  if (!result.ok) throw Error('Could not check the local content library.')
  const data = await result.json()
  if (data?.installed === false) return 'missing'
  if (data?.installed === true && data.bytes === item.bytes) return 'installed'
  throw Error('Unexpected library status. Check Companion and try again.')
}

export function requestContentFile(key: string, signal?: AbortSignal): Promise<Response> {
  const entry = contentFiles.get(key)
  if (!entry) throw Error('Unknown library file.')
  return localFetch(
    'packages',
    libraryRoute,
    {signal, cache: 'no-store', headers: {'X-Humanoit': entry.item.revision + ':' + entry.index}},
    {interactive: false},
  )
}

// A returning tab may still have a service worker from before this skin
// existed. The tab owns the Companion grant and can verify the maps directly.
// Workers and the local development server use the existing asset routes.
export async function contentImage(key: string): Promise<Blob> {
  if (!contentFiles.has(key)) throw Error('Unknown library file.')
  if (web && currentCompanion()) {
    const response = await requestContentFile(key)
    if (!response.ok) throw Error('Library file is unavailable.')
    const bytes = await response.arrayBuffer()
    if (
      !matchesHash(
        (files as Record<string, {bytes: number; sha256: string}>)[key],
        bytes.byteLength,
        await digest(bytes),
      )
    )
      throw Error('Invalid library file.')
    return new Blob([bytes], {type: 'image/png'})
  }
  const url = ((import.meta as ViteImportMeta).env?.BASE_URL || './') + key.slice('Addons/'.length)
  const response = await fetch(url, {mode: 'same-origin', redirect: 'error', cache: 'no-store'})
  if (!response.ok) throw Error('Library file is unavailable.')
  return response.blob()
}

// One quiet reminder per catalog, per browser. Viewing the offer never counts
// as installation. After an upgrade the new download option is shown once.
const seenKey = 'humanoit.library.seen'
const edition = (): string => [librarySupport(), ...libraryItems.map(item => item.revision)].join(':')
export function markLibrarySeen(): void {
  if (!web || librarySupport() === 'offline') return
  try {
    localStorage.setItem(seenKey, edition())
  } catch {}
  window.dispatchEvent(new Event('humanoit-library-seen'))
}

export async function hasNewContent(): Promise<boolean> {
  if (!web || librarySupport() === 'offline') return false
  try {
    if (localStorage.getItem(seenKey) === edition()) return false
  } catch {}
  for (const item of libraryItems) {
    const state = await libraryStatus(item)
    if (state === 'upgrade' || state === 'missing') return true
  }
  return false
}
