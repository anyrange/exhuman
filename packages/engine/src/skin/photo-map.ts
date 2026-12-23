// exhuman: the complexion of a person, read from a picture and kept in the look: freckles, moles, blush and the
// tone of a beard, each as a ratio to the person's own skin. The tone of the look still sets the colour.
//
// The map lies on the resting face, unrolled round a cylinder as in detail.ts. It is part of the project (a string
// in the look), so it takes undo, saving and session snapshots without any code of its own.
import {deflateSync, inflateSync} from 'fflate'
import type {Look, PhotoSkin} from '../types/state.ts'

/** Texels along each side of the map. */
export const photoSize = 640
/** Millimetres of skin along each side: a texel is a third of one. */
export const photoSpan = 208
/** The upper edge in millimetres above eye level, as in `skin.set marks`. */
export const photoTop = 90
/** Colour and weight change slowly, so they are kept coarser than light. */
const COARSE = 4
const coarseSize = photoSize / COARSE
/** Steps per unit of the natural logarithm. */
const LIGHT_STEPS = 48
const COLOR_STEPS = 96

/** Each plane has `photoSize`² values, row 0 lowest on the face. */
export interface PhotoPlanes {
  /** ln of green, which carries most of the brightness, relative to the person's plain skin. */
  readonly light: Float32Array
  /** ln of red and of blue over green, relative to the same. */
  readonly red: Float32Array
  readonly blue: Float32Array
  /** 0..1: how much the picture says about this spot. */
  readonly weight: Float32Array
}

export const emptyPlanes = (): PhotoPlanes => ({
  light: new Float32Array(photoSize ** 2),
  red: new Float32Array(photoSize ** 2),
  blue: new Float32Array(photoSize ** 2),
  weight: new Float32Array(photoSize ** 2),
})

/** Where a point of the resting body lies on the map, in texels. */
export const onPhoto = (x: number, y: number, z: number): [number, number] => [
  ((Math.atan2(x, z - 0.012) * 82) / photoSpan + 0.5) * photoSize,
  (((y - 1.6) * 1000 - photoTop) / photoSpan + 1) * photoSize,
]

const byte = (v: number) => Math.max(-127, Math.min(127, Math.round(v))) & 255
const signed = (v: number) => (v > 127 ? v - 256 : v)

function coarse(plane: Float32Array, weight: Float32Array | null): Float32Array {
  const out = new Float32Array(coarseSize ** 2)
  for (let y = 0; y < coarseSize; y++)
    for (let x = 0; x < coarseSize; x++) {
      let sum = 0,
        all = 0
      for (let j = 0; j < COARSE; j++)
        for (let i = 0; i < COARSE; i++) {
          const at = (y * COARSE + j) * photoSize + x * COARSE + i,
            w = weight ? weight[at]! + 1e-6 : 1
          sum += plane[at]! * w
          all += w
        }
      out[y * coarseSize + x] = sum / all
    }
  return out
}

/** Neighbours are alike, so only the difference to the one on the left is packed. */
function differences(plane: Uint8Array, width: number) {
  for (let i = plane.length - 1; i > 0; i--) if (i % width) plane[i] = (plane[i]! - plane[i - 1]!) & 255
}
function sums(plane: Uint8Array, width: number) {
  for (let i = 1; i < plane.length; i++) if (i % width) plane[i] = (plane[i]! + plane[i - 1]!) & 255
}

const LIGHT = photoSize ** 2
const PACKED = LIGHT + 3 * coarseSize ** 2
/** Far above what a face needs; more is not one of ours. */
export const photoLimit = 600_000

export function packPhoto({light, red, blue, weight}: PhotoPlanes): string {
  const bytes = new Uint8Array(PACKED)
  for (let i = 0; i < LIGHT; i++) bytes[i] = weight[i]! > 0.004 ? byte(light[i]! * LIGHT_STEPS) : 0
  const small = [coarse(red, weight), coarse(blue, weight)].map(p => p.map(v => v * COLOR_STEPS))
  small.push(coarse(weight, null).map(v => v * 127))
  differences(bytes.subarray(0, LIGHT), photoSize)
  for (const [k, plane] of small.entries()) {
    const part = bytes.subarray(LIGHT + k * coarseSize ** 2, LIGHT + (k + 1) * coarseSize ** 2)
    for (let i = 0; i < part.length; i++) part[i] = byte(plane[i]!)
    differences(part, coarseSize)
  }
  const packed = deflateSync(bytes, {level: 9})
  let text = ''
  for (let i = 0; i < packed.length; i += 8192) text += String.fromCharCode(...packed.subarray(i, i + 8192))
  return btoa(text)
}

export function unpackPhoto(map: unknown): PhotoPlanes {
  if (typeof map !== 'string' || !map.length || map.length > photoLimit || !/^[A-Za-z0-9+/]+={0,2}$/.test(map))
    throw Error('Invalid photo skin')
  const bytes = new Uint8Array(PACKED + 1)
  let read: Uint8Array
  try {
    // A fixed target: a crafted map cannot grow beyond it.
    read = inflateSync(
      Uint8Array.from(atob(map), c => c.charCodeAt(0)),
      {out: bytes},
    )
  } catch {
    throw Error('Invalid photo skin')
  }
  if (read.length !== PACKED) throw Error('Invalid photo skin size')
  sums(read.subarray(0, LIGHT), photoSize)
  const out = emptyPlanes()
  for (let i = 0; i < LIGHT; i++) out.light[i] = signed(read[i]!) / LIGHT_STEPS
  for (const [k, [plane, steps]] of (
    [
      [out.red, COLOR_STEPS],
      [out.blue, COLOR_STEPS],
      [out.weight, 127],
    ] as const
  ).entries()) {
    const part = read.subarray(LIGHT + k * coarseSize ** 2, LIGHT + (k + 1) * coarseSize ** 2)
    sums(part, coarseSize)
    for (let y = 0; y < photoSize; y++) {
      const v = Math.max(0, Math.min(coarseSize - 1, (y + 0.5) / COARSE - 0.5)),
        y0 = Math.min(coarseSize - 2, Math.floor(v)),
        fy = v - y0
      for (let x = 0; x < photoSize; x++) {
        const u = Math.max(0, Math.min(coarseSize - 1, (x + 0.5) / COARSE - 0.5)),
          x0 = Math.min(coarseSize - 2, Math.floor(u)),
          fx = u - x0
        const at = y0 * coarseSize + x0,
          value = (i: number) => signed(part[i]!)
        plane[y * photoSize + x] =
          ((value(at) * (1 - fx) + value(at + 1) * fx) * (1 - fy) +
            (value(at + coarseSize) * (1 - fx) + value(at + coarseSize + 1) * fx) * fy) /
          steps
      }
    }
  }
  return out
}

/** Checks a photo skin that comes from a file; throws on a damaged one. */
export function checkedPhoto(value: unknown): PhotoSkin | undefined {
  if (value == null) return undefined
  const {version, map, strength, from} = value as Partial<PhotoSkin>
  if (version !== 1) throw Error('Unknown photo skin version')
  unpackPhoto(map)
  return {
    version: 1,
    map: map!,
    strength: typeof strength === 'number' && Number.isFinite(strength) ? Math.max(0, Math.min(100, strength)) : 100,
    from: (Array.isArray(from) ? from : [])
      .slice(0, 4)
      .flatMap(entry =>
        typeof entry?.picture === 'string' && typeof entry.sha256 === 'string'
          ? [{picture: entry.picture.slice(0, 1000), sha256: entry.sha256.slice(0, 64)}]
          : [],
      ),
  }
}

export const hasPhoto = (look: Look): boolean => !!look.photoSkin && look.photoSkin.strength > 0

// The map goes into four extra layers of the dermis texture: another sampler would exceed WebGL's minimum of 16.
// Each holds a quarter of it with a border, so that filtering never reads across the edge of a layer.
const LAYER = 384
const TILE = photoSize / 2
const BORDER = (LAYER - TILE) / 2
export const photoLayers = 4
export const firstPhotoLayer = 3

/** Bytes of a value: 128 is no change, as in the packed map. */
const SHADE = 100

/** Writes the map into its layers of the dermis texture. */
export function drawPhoto(planes: PhotoPlanes, data: Uint8Array): void {
  const start = firstPhotoLayer * LAYER * LAYER * 4
  const shade = (v: number) => Math.max(0, Math.min(255, Math.round(128 + v * SHADE)))
  for (let layer = 0; layer < photoLayers; layer++)
    for (let y = 0; y < LAYER; y++)
      for (let x = 0; x < LAYER; x++) {
        const u = Math.max(0, Math.min(photoSize - 1, x - BORDER + (layer % 2) * TILE)),
          v = Math.max(0, Math.min(photoSize - 1, y - BORDER + (layer >> 1) * TILE))
        const from = v * photoSize + u,
          to = start + 4 * ((layer * LAYER + y) * LAYER + x)
        data[to] = shade(planes.light[from]!)
        data[to + 1] = shade(planes.red[from]!)
        data[to + 2] = shade(planes.blue[from]!)
        data[to + 3] = Math.round(255 * Math.max(0, Math.min(1, planes.weight[from]!)))
      }
}

// Compiled in only for a look with a photo skin. `photoColor` is the pigment the picture asks for and
// `photoHeld` how much of it to take; both are read again by the detail that lies over it.
export const photoGLSL = `
#ifdef SKIN_PHOTO
uniform vec4 skinOwn;
vec3 photoColor=vec3(0.);
float photoHeld=0.;
void readPhoto(vec3 p,vec4 gain){
  vec2 st=vec2(atan(p.x,p.z-.012)*82.,(p.y-1.6)*1000.-${photoTop.toFixed(1)})/${photoSpan.toFixed(1)}+vec2(.5,1.);
  vec2 dx=dFdx(st),dy=dFdy(st);
  // From the bare tone: the blush that the engine paints on every face would come on top of the person's own.
  vec3 tone=skinOwn.rgb*gain.rgb;
  tone=mix(vec3(dot(tone,vec3(.2126,.7152,.0722))),tone,gain.w);
  photoHeld=0.;photoColor=tone;
  if(st.x<=0.||st.y<=0.||st.x>=1.||st.y>=1.)return;
  const float share=${(TILE / LAYER).toFixed(8)};
  vec2 cell=floor(st*2.);
  vec2 uv=(st*2.-cell)*share+${(BORDER / LAYER).toFixed(8)};
  vec4 own=textureGrad(dermis,vec3(uv,${firstPhotoLayer}.+cell.x+2.*cell.y),dx*2.*share,dy*2.*share);
  vec3 seen=(own.rgb*255.-128.)/${SHADE.toFixed(1)};
  vec3 shift=seen.x+vec3(seen.y,0.,seen.z);
  photoColor=tone*exp(shift);
  photoHeld=own.a*skinOwn.w;
}
#endif
`
