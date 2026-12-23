// Ambient declarations for the bundler features the engine uses. Both engine tsconfigs include
// this file. It declares only what the sources import or read today:
//   `?raw`                    app/export.ts, hair-studio/locks/package-worker.ts
//   `virtual:dynamic-version` motion/preview-worker.ts, hair-studio/locks/prepare.ts
//                             (packages/engine/vite.engine.js)
//   `?url`                    match/landmarks.ts
//   `virtual:dynamic-version` motion/preview-worker.ts, hair-studio/locks/prepare.ts,
//                             clothing/solve-cache.ts (packages/engine/vite.engine.js)
//   `import.meta.env`         BASE_URL, MODE, DEV
// JSON imports need nothing here: `resolveJsonModule` types them from their contents.
//
// Not `vite/client`: it declares `import.meta.env` as always present, but the engine also runs
// under Node (tests, the headless exporter), where it is `undefined`, and the code tests for that
// (`import.meta.env?.BASE_URL`). Files that run only in the page assert it (`import.meta.env!`).

/** A file's text (`import text from './x?raw'`). */
declare module '*?raw' {
  const source: string
  export default source
}

/** Where the page finds a file (`import address from './x?url'`). */
declare module '*?url' {
  const address: string
  export default address
}

/**
 * The digest of the engine's sources, which versions the caches of hair and motion
 * (`versionPlugin` in packages/engine/vite.engine.js).
 */
declare module 'virtual:dynamic-version' {
  const version: string
  export default version
  export const bodyVersion: string | undefined
  export const lockVersion: string | undefined
}

/** The Vite environment the engine reads. */
interface ImportMetaEnv {
  readonly BASE_URL: string
  readonly MODE: string
  readonly DEV: boolean
}

interface ImportMeta {
  /** Set by Vite in the page and its workers; `undefined` under Node. */
  readonly env?: ImportMetaEnv
}
