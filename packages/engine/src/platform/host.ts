/** `import.meta.env` exists only when Vite serves or builds the page; Node test runs have none. */
export interface ViteImportMeta {
  env?: {MODE?: string; BASE_URL?: string}
}
