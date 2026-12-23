// Fixed publisher inputs. No client-supplied URLs or paths.
import {anatomyArchive} from './anatomy-source.ts'
import {packFile, packFiles} from './pack-files.ts'
import type {Pin} from './types.ts'

/** A file may carry an older pinned version next to the current one. */
export type Hashes = Pin & {readonly legacy?: Pin | undefined}

/** An optional package: a publisher file, installed as it is or converted into the pack file `key`. */
export interface ManagedPackage {
  readonly title: string
  readonly use: string
  readonly publisher: string
  readonly license: string
  readonly terms: string
  readonly url: string
  /** The size and digest of the download. */
  readonly bytes: number
  readonly sha256?: string | undefined
  /** Its name in the package store. */
  readonly path: string
  readonly key?: string | undefined
  readonly revision: string
}

// Size alone is useful for discovery but cannot distinguish two versions
// of a fixed-width groom. Validate both fields together on every read.
export function expectedHash(record: Hashes, size: number): string | undefined {
  if (record.bytes === size) return record.sha256
  if (record.legacy?.bytes === size) return record.legacy.sha256
}
export function matchesHash(record: Hashes, size: number, hash: string) {
  return (
    Number.isSafeInteger(size) &&
    typeof hash === 'string' &&
    ((record.bytes === size && record.sha256 === hash) ||
      (record.legacy?.bytes === size && record.legacy.sha256 === hash))
  )
}
export const entries = Object.entries(packFiles)
export const textileKeys = entries.filter(([, record]) => record.group === 'textiles').map(([key]) => key)

const landmarkModel = (id: string, item: Pick<ManagedPackage, 'title' | 'use' | 'bytes' | 'url'> & Pin) =>
  Object.freeze({
    ...item,
    publisher: 'Google MediaPipe',
    license: 'Apache 2.0',
    terms: './licenses/MediaPipe.txt',
    revision: 'mediapipe-v1-' + item.sha256,
    path: id + '.task',
  })
export const models = Object.freeze({
  face: landmarkModel('face', {
    title: 'Face landmarks',
    use: 'Find facial features in a reference photo.',
    bytes: 3758596,
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  }),
  pose: landmarkModel('pose', {
    title: 'Body landmarks',
    use: 'Match a pose and silhouette to a reference photo.',
    bytes: 9398198,
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    sha256: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
  }),
})

const conversion = <Item extends Omit<ManagedPackage, 'revision'> & {readonly key: string}>(id: string, item: Item) =>
  Object.freeze({...item, revision: id + '-v1-' + packFile(item.key).sha256})
export const conversions = Object.freeze({
  anatomy: conversion('anatomy', {
    title: 'Facial anatomy',
    publisher: 'BodyParts3D',
    license: 'CC BY 4.0',
    terms: './licenses/BodyParts3D.txt',
    bytes: 2797236,
    // No digest: its members are fetched and pinned one by one (package-convert.ts), never the whole archive.
    key: 'Addons/anatomy/atlas.json',
    path: 'atlas.json',
    url: anatomyArchive.url,
    use: 'Download selected skull surfaces and simplify them locally for tissue simulation.',
  }),
  lips: conversion('lips', {
    title: 'Lip relief',
    publisher: 'Lee Perry-Smith',
    license: 'CC BY 3.0',
    terms: './licenses/LipScan.txt',
    bytes: 43603192,
    key: 'Addons/portrait/lip-scan/height.r8',
    path: 'height.r8',
    url: 'https://casual-effects.com/g3d/data10/research/model/lpshead/lpshead.zip',
    sha256: 'cc683bb006de4c1770ffbf0ec6da64c02df0173398001013b3782814b6d619ca',
    use: 'Extract lip surface detail locally from the Infinite scan. Reopen the project to apply it.',
  }),
})
/** The optional packages. `exh setup --optional` installs the converted ones; any of them counts when present. */
export const managed: Readonly<Record<string, ManagedPackage>> = Object.freeze({...models, ...conversions})

// Only these add-ons can be requested by their legacy asset URLs.
export const addonPaths = new Map(
  entries
    .filter(
      ([key]) => key.startsWith('Addons/') && (!/\.(txt|json)$/.test(key) || key.startsWith('Addons/accessories/')),
    )
    .map(([key]) => [key.slice('Addons/'.length), key]),
)
export const atlasKey = 'Addons/anatomy/atlas.json'
export const contactKey = 'Addons/stockings/contact.txt'
