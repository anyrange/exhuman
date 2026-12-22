/** One finished export (`app/export.ts` `buildAsset`): the file, before anything sends it. */
export interface ExportedAsset {
  data: Blob | Uint8Array | ArrayBuffer | string
  name: string
  type: string
}
