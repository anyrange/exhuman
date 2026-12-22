// Only packaged character files can be loaded through this adapter. Never use
// a project name or an arbitrary filesystem path as a model source.
import files from '../../../setup/pack-files.json' with {type: 'json'}
import {expectedHash} from '../../../setup/package-catalog.mjs'
import type {NodeProbeGlobal} from '../types/engine.ts'
import type {PackFileRecord, RuntimeGlobal, RuntimeReadOptions} from '../types/epic.ts'

declare const window: unknown

const base = import.meta.env?.BASE_URL || './'
const local: RequestInit = {mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store'}
function record(name: string): PackFileRecord {
  if (typeof name !== 'string' || !Object.hasOwn(files, 'Runtime/' + name))
    throw Error('Unknown character package file.')
  return (files as Record<string, PackFileRecord>)['Runtime/' + name]
}

// Images and streamed decoders use the same allowlist as binary readers.
// A dedicated worker receives the editor's base URL from its owner.
export function runtimeURL(name: string, root: string = (globalThis as RuntimeGlobal).conformRoot || base): string {
  record(name)
  if (root === base) return base + name
  const url = new URL(name, root)
  if (url.origin !== globalThis.location?.origin || url.username || url.password)
    throw Error('Character files must come from the editor origin.')
  return url.href
}
export function fetchRuntime(name: string, {root, signal}: RuntimeReadOptions = {}): Promise<Response> {
  return fetch(runtimeURL(name, root), {...local, signal})
}

// Locally converted models work without the reference renders. A new preset
// may have no catalog entry at all, or a user may omit an optional JPEG.
export function presetPreview(key: string): string | null {
  const file = 'thumbs/' + key + '.jpg'
  return Object.hasOwn(files, 'Runtime/' + file) ? runtimeURL(file) : null
}

// Node's package store, the local server and the web service worker all
// verify the same digest before releasing bytes. No Node or asset imports
// enter a browser bundle. Callers receive a standalone Uint8Array which
// can be transferred to workers without exposing an underlying buffer pool.
async function installed(key: string, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const path = '../../../setup/package-store.mjs'
  const {readMountedFile} = await import(/* @vite-ignore */ path)
  signal?.throwIfAborted()
  const bytes = await readMountedFile(key)
  signal?.throwIfAborted()
  return bytes.byteLength === bytes.buffer.byteLength ? new Uint8Array(bytes.buffer) : new Uint8Array(bytes)
}

export async function readRuntime(
  name: string,
  {root, signal, onProgress}: RuntimeReadOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const item = record(name)
  signal?.throwIfAborted()
  if (typeof window === 'undefined' && (globalThis as NodeProbeGlobal).process?.versions?.node) {
    const data = await installed('Runtime/' + name, signal)
    onProgress?.(1)
    return data
  }
  const response = await fetchRuntime(name, {root, signal})
  if (!response.ok) throw Error('Character package file unavailable · ' + name)
  if (!onProgress || !response.body) {
    const data = new Uint8Array(await response.arrayBuffer())
    if (!expectedHash(item, data.length)) throw Error('Incompatible character package file · ' + name)
    onProgress?.(1)
    return data
  }
  const bytes = Math.max(item.bytes, item.legacy?.bytes || 0)
  const data = new Uint8Array(bytes)
  const reader = response.body.getReader()
  let offset = 0
  try {
    for (;;) {
      const {value, done} = await reader.read()
      if (done) break
      if (offset + value.length > bytes) throw Error('Oversized character package file · ' + name)
      data.set(value, offset)
      offset += value.length
      onProgress(offset / bytes)
    }
    if (!expectedHash(item, offset)) throw Error('Incomplete character package file · ' + name)
    if (offset === bytes) return data
    onProgress(1)
    return data.slice(0, offset)
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
}

export async function readAthletic(): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof window === 'undefined' && (globalThis as NodeProbeGlobal).process?.versions?.node)
    return installed('BodySources/Athletic.body')
  const response = await fetch(base + 'api/humanoit/athletic-body', local)
  if (!response.ok) throw Error('Athletic body data unavailable')
  return new Uint8Array(await response.arrayBuffer())
}

// The browser receives a decoded tile from the local server or web worker.
// The original compressed source never needs to enter the material loader.
export async function readBodyTile(index: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isInteger(index) || index < 0 || index > 8) throw Error('Invalid body texture index')
  const response = await fetch(base + 'api/humanoit/body-detail/' + index, local)
  if (!response.ok) throw Error('Body detail maps unavailable')
  return new Uint8Array(await response.arrayBuffer())
}

export async function groomIndex(): Promise<unknown[]> {
  const response = await fetch(base + 'api/humanoit/grooms', local)
  if (response.status === 404 || response.headers.get('content-type')?.startsWith('text/html')) return []
  if (!response.ok) throw Error('Could not read the local hairstyle library.')
  const cuts = await response.json()
  if (!Array.isArray(cuts)) throw Error('Invalid local hairstyle library.')
  return cuts
}
