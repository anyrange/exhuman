// Setup callers need the converter contract. The engine checks its mesh implementation
// under the numeric-loop settings in packages/engine/tsconfig.json.
export function checkMaps(options?: {
  signal?: AbortSignal | undefined
}): Promise<{available: true} | {available: false; reason: string}>

export function convertMaps(options: {
  body: Uint8Array
  outputs: {
    'Runtime/studio/epic.ao': string
    'Runtime/studio/epic.skin': string
  }
  signal?: AbortSignal | undefined
  progress?: ((message: string) => void) | undefined
}): Promise<void>
