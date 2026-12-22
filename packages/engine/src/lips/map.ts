// Version 1 stores two neutral-space lip strips in RGBA8. R is height, G
// pigment variation, B roughness and A wetness. No photograph or URL.
export const lipMapWidth = 512,
  lipMapHeight = 256
import type {Look} from '../types/state.ts'
import type {LipMapSource} from '../types/conform.ts'

const size = lipMapWidth * lipMapHeight * 4
const encodedLength = 4 * Math.ceil(size / 3)
const prefix = (source: string): string => 'lip1:' + source + ':'

export function packLipMap(bytes: Uint8Array, source: string): string {
  if (source !== 'photo' && source !== 'generated') throw Error('Invalid lip map source')
  if (!(bytes instanceof Uint8Array) || bytes.length !== size) throw Error('Invalid lip map size')
  let binary = ''
  for (let i = 0; i < size; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return prefix(source) + btoa(binary)
}

export function unpackLipMap(value: string): {bytes: Uint8Array; source: LipMapSource} {
  const source = typeof value === 'string' && (['photo', 'generated'] as const).find(s => value.startsWith(prefix(s)))
  if (!source || value.length !== prefix(source).length + encodedLength) throw Error('Invalid lip map')
  const text = value.slice(prefix(source).length)
  // 512 × 256 × 4 bytes leave two bytes in the final base64 triplet.
  if (!/[AEIMQUYcgkosw048]=$/.test(text) || /[^A-Za-z0-9+/]/.test(text.slice(0, -1)))
    throw Error('Invalid lip map encoding')
  const binary = atob(text)
  if (binary.length !== size) throw Error('Invalid lip map size')
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i++) bytes[i] = binary.charCodeAt(i)
  return {bytes, source}
}

export function validateLipLook(look: Partial<Look>): void {
  if (look.lipMap != null) unpackLipMap(look.lipMap)
  for (const key of ['lipMapStrength', 'lipLowerMix', 'lipScattering', 'lipDefinition'] as const) {
    const n = look[key]
    if (n !== undefined && (!Number.isFinite(n) || n < 0 || n > 100)) throw Error('Invalid lip material value')
  }
  const color = look.lipLowerColor
  if (color !== undefined && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)))
    throw Error('Invalid lower lip color')
}
