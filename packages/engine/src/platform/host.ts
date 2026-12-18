/** `import.meta.env` exists only when Vite serves or builds the page; Node test runs have none. */
export interface ViteImportMeta {
  env?: {MODE?: string; BASE_URL?: string}
}

// The build target sets the trust boundary, including on a localhost preview.
export const web = (import.meta as ViteImportMeta).env?.MODE === 'web'

// Runtime inputs replace the developer machine's private build-time hashes.
export let packVersion: string | undefined
export function setPackVersion(version: string | undefined): void {
  packVersion = version
}
