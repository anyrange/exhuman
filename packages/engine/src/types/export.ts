import type {GameGlbOptions} from './studio.ts'

/** One finished export (`app/export.ts` `buildAsset`): the file, before anything sends it. */
export interface ExportedAsset {
  data: Blob | Uint8Array | ArrayBuffer | string
  name: string
  type: string
}

/** `app/export.ts` `buildGame` options. */
export type GameAssetOptions = Omit<GameGlbOptions, 'onGarments' | 'clips'> & {
  expressions?: boolean
  /** Clips to add, by name. */
  clips?: readonly string[]
}
/** One game export: a GLB per level of detail, most detailed first. */
export interface GameAsset {
  name: string
  /** Triangles before any level is simplified. */
  triangles: number
  levels: {target: number; error: number; data: Uint8Array}[]
}
