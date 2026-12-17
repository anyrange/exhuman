// @ts-nocheck -- phase-1 untyped; remove when typed (batch F-B)
// The build target sets the trust boundary, including on a localhost preview.
export const web = import.meta.env?.MODE === 'web'

// Runtime inputs replace the developer machine's private build-time hashes.
export let packVersion
export function setPackVersion(version) {
  packVersion = version
}
