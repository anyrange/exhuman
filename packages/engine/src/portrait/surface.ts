// Facial fitting units are millimetres, with height relative to the 1.6 m plane.
import * as T from 'three'
import type {NumericArray} from '../types/geometry.ts'

export const {PI, sin, cos, sqrt, abs, pow, max, min, exp} = Math
export const TAU = 2 * PI
export const sat = (x: number): number => min(1, max(0, x))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smooth = (a: number, b: number, x: number): number => {
  const t = sat((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const sq = (x: number): number => x * x
export const bell = (x: number): number => exp(-x * x)
export const spot = (x: number, y: number, cx: number, cy: number, w: number, h: number): number =>
  exp(-sq((x - cx) / w) - sq((y - cy) / h))
export function random(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

export const local = (a: NumericArray, i: number): T.Vector3 =>
  new T.Vector3(a[i * 3] * 1000, a[i * 3 + 1] * 1000 - 1600, a[i * 3 + 2] * 1000)
export function path(a: NumericArray, ids: number[]): T.CatmullRomCurve3 {
  const ps = ids.map(i => local(a, i))
  return new T.CatmullRomCurve3(ps)
}

// Skin and accessories share a closed head surface. The cheek points and
// the midline of the face have 100% head weight on the body rig.
export function follower(anchor: NumericArray, group: T.Object3D): (v: NumericArray, shape?: NumericArray) => void {
  const x = new T.Vector3(),
    y = x.clone(),
    z = x.clone(),
    c = x.clone(),
    b = x.clone()
  const neutral = new T.Matrix4(),
    now = new T.Matrix4()
  function fit(v: NumericArray, target: T.Matrix4): T.Matrix4 {
    c.fromArray(v, 3 * 9958)
    b.fromArray(v, 3 * 15954)
    x.subVectors(c, b)
    c.lerp(b, 0.5)
    y.fromArray(v, 3 * 2949).sub(b.fromArray(v, 3 * 2970))
    const scale = x.length()
    x.normalize()
    z.crossVectors(x, y).normalize()
    y.crossVectors(z, x)
    return target.makeBasis(x, y, z).scale(b.setScalar(scale)).setPosition(c)
  }
  let reference: NumericArray | undefined
  return (v, shape = anchor) => {
    if (reference !== shape) {
      fit(shape, neutral).invert()
      reference = shape
    }
    fit(v, now).multiply(neutral).decompose(group.position, group.quaternion, group.scale)
    group.updateMatrix()
  }
}

export class Surface {
  p: number[] = []
  uv: number[] = []
  tri: number[] = []
  rgb: number[] = []
  vertex(x: number, y: number, z: number, u: number, v: number, r: number = 1, g: number = r, b: number = r): void {
    this.p.push(x * 0.001, 1.6 + y * 0.001, z * 0.001)
    this.uv.push(u, v)
    this.rgb.push(r, g, b)
  }
  // Connect two consecutive sampled rings, each containing stride points.
  connect(first: number, stride: number, reverse: boolean = false): void {
    for (let j = 0; j < stride - 1; j++) {
      const a = first + j,
        b = a + stride
      if (reverse) this.tri.push(a, b, a + 1, a + 1, b, b + 1)
      else this.tri.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  get size(): number {
    return this.p.length / 3
  }
  geometry(): T.BufferGeometry {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.rgb, 3))
    g.setIndex(this.tri)
    g.computeVertexNormals()
    return g
  }
  mesh(name: string, mat: T.Material | T.Material[]): T.Mesh {
    const obj = new T.Mesh(this.geometry(), mat)
    obj.name = name
    obj.castShadow = false
    obj.receiveShadow = true
    return obj
  }
}

export function map(
  w: number,
  h: number,
  sample: (u: number, v: number) => number[],
  repeat: boolean = false,
): T.DataTexture {
  const rgba = new Uint8Array(4 * w * h)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const [r, g, b, a = 1] = sample((x + 0.5) / w, (y + 0.5) / h)
      rgba[i] = sat(r) * 255 + 0.5
      rgba[i + 1] = sat(g) * 255 + 0.5
      rgba[i + 2] = sat(b) * 255 + 0.5
      rgba[i + 3] = sat(a) * 255 + 0.5
    }
  const tex = new T.DataTexture(rgba, w, h, T.RGBAFormat)
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.colorSpace = T.SRGBColorSpace
  if (repeat) tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}
