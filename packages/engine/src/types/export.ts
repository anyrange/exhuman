/** One finished export (`app/export.ts` `buildAsset`): the file, before anything downloads or sends it. */
export interface ExportedAsset {
  data: Blob | Uint8Array | ArrayBuffer | string
  name: string
  type: string
  /** Whether the publisher's terms cover the file; the download decides from its name when unset. */
  covered?: boolean
}
