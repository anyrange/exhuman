import {contentFiles} from '../../../setup/content-catalog.mjs'
import type {ViteImportMeta} from './host.ts'

/** Reads a content library image from the local asset routes, in the page and in its workers. */
export async function contentImage(key: string): Promise<Blob> {
  if (!contentFiles.has(key)) throw Error('Unknown library file.')
  const url = ((import.meta as ViteImportMeta).env?.BASE_URL || './') + key.slice('Addons/'.length)
  const response = await fetch(url, {mode: 'same-origin', redirect: 'error', cache: 'no-store'})
  if (!response.ok) throw Error('Library file is unavailable.')
  return response.blob()
}
