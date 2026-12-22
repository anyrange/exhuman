import * as T from 'three'
import {Surface, map, PI, TAU, sin, cos, min, max, lerp, smooth, bell, random} from './surface.ts'
import {scalpRadius, chart, hairline} from './scalp.ts'
import {groom, chignon} from './groom.ts'
import type {HairChart, HairLayerSurface, PortraitOptions, PortraitSource, ScalpSample} from '../types/portrait.ts'

function silk(): T.DataTexture {
  const rand = random(7562813)
  const samples = new Float32Array(512)
  for (let i = 0; i < samples.length; i++) samples[i] = rand() - 0.5
  const noise = (x: number, n: number): number => {
    const p = x * n,
      i = Math.floor(p)
    return lerp(samples[(i + n) % n], samples[(i + n + 1) % n], p - i)
  }
  const tex = map(
    512,
    128,
    (u, v) => {
      const phase = TAU * v
      const f = u + 0.004 * sin(phase + TAU * 4 * u) + 0.002 * sin(phase * 2 + TAU * 8 * u)
      const a = 0.777 + 0.33 * noise(f, 256) + 0.19 * noise(f, 128) + 0.156 * noise(f, 64) + 0.207 * noise(f, 21)
      const t = a + 0.038 * cos(phase * 2 + f * TAU * 37) + 0.023 * (rand() - 0.5)
      return [t, t, t]
    },
    true,
  )
  tex.name = 'Combed fibres'
  return tex
}

function cap(field: HairChart, crop: boolean): HairLayerSurface {
  const buf = new Surface() as HairLayerSurface
  const steps = 244,
    top = PI * 0.5 - 0.0001
  const s = {} as ScalpSample
  buf.fade = []
  let left: {grid: number[]; offset: number} | undefined
  // Uniform latitude rings above the hairline avoid a stretched texture
  // over the temples where the contour rapidly changes direction.
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps - 0.5) * TAU
    const k = hairline(a, crop)
    const grid = [k, k + 0.015, k + 0.032]
    for (let j = Math.floor((top - k - 0.046) / 0.029); j >= 0; j--) grid.push(top - j * 0.029)
    const offset = buf.size
    for (const b of grid) {
      field.sample(a, b, s)
      buf.vertex(s.x, s.y, s.z, (s.flow / TAU) * 12, s.rho * 1.12, s.tone)
      buf.fade.push(s.fade)
    }
    if (left) {
      let u = 0,
        v = 0
      while (u + 1 < left.grid.length || v + 1 < grid.length) {
        const advanceLeft = (left.grid[u + 1] ?? Infinity) < (grid[v + 1] ?? Infinity)
        buf.tri.push(left.offset + u, offset + v, advanceLeft ? left.offset + ++u : offset + ++v)
      }
    }
    left = {grid, offset}
  }
  buf.wrap = left!.grid.length
  return buf
}

function fineMap(): T.DataTexture {
  const rand = random(630125)
  const seeds = Float32Array.from({length: 512}, () => rand())
  const tex = map(512, 64, (u, v) => {
    const x = 512 * u + 2.1 * sin(v * 4.5 + u * TAU * 2) + 4.37 * v
    const seed = seeds[(512 + Math.floor(x)) % 512]
    const root = 0.28 + 0.258 * seed + 0.017 * sin(u * TAU * 11) + 0.027 * sin(u * TAU * 5)
    const value = 0.704 + 0.15 * seed + 0.086 * sin(u * TAU * 11)
    const alpha = smooth(root - 0.23, root + 0.25, v) * (1 - smooth(0.71, 1, v))
    return [value, value, value, alpha]
  })
  tex.wrapS = T.RepeatWrapping
  tex.name = 'Hairline feathering'
  return tex
}

function fringe(field: HairChart, crop: boolean): HairLayerSurface {
  const n = 320,
    m = 9,
    buf = new Surface() as HairLayerSurface
  const q = {} as ScalpSample
  buf.fade = []
  for (let j = 0; j <= m; j++) {
    const t = j / m
    for (let i = 0; i <= n; i++) {
      const start = TAU * (i / n - 0.5)
      const width = (crop ? 0.113 : 0.094) + 0.018 * bell(start / 0.73)
      const offset = (t - 0.61) * width
      const a = start + offset * sin(start * 2) * 0.57
      const b = hairline(start, crop) + offset
      field.sample(a, b, q)
      const d = max(0.61 - q.lift, 0.48)
      buf.vertex(q.x + d * q.nx, q.y + d * q.ny, q.z + d * q.nz, (12 * i) / n, t, 1.47)
      buf.fade.push(min(1, q.fade * 1.06))
    }
    if (j) buf.connect((j - 1) * (n + 1), n + 1)
  }
  return buf
}

function normalMap(tex: T.DataTexture): T.DataTexture {
  const {data, width, height} = tex.image as {data: Uint8Array; width: number; height: number}
  const bytes = new Uint8Array(data.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      const h = (u: number, v: number): number =>
        data[4 * (((y + height + v) % height) * width + ((x + width + u) % width))] / 255
      const nx = (h(-1, 0) - h(1, 0)) * 0.45,
        ny = (h(0, -1) - h(0, 1)) * 0.13
      const k = 1 / Math.hypot(nx, ny, 1)
      bytes[offset] = 128 + 127 * nx * k
      bytes[offset + 1] = 128 + 127 * ny * k
      bytes[offset + 2] = 128 + 127 * k
      bytes[offset + 3] = 255
    }
  const normal = tex.clone()
  normal.source = new T.Source({data: bytes, width, height})
  normal.colorSpace = T.NoColorSpace
  normal.name = 'Fibre relief'
  normal.needsUpdate = true
  return normal
}

function colourModel(
  root: T.Object3D,
  mat: T.Material,
  edgeMat: T.Material,
  clay: T.Material,
): {
  add(fields: HairLayerSurface, name: string, edge?: boolean): void
  update(options: Pick<PortraitOptions, 'skin' | 'hairColor' | 'mode'>): void
  root: T.Object3D
} {
  const layers: {
    obj: T.Mesh
    edge: boolean
    attr: T.BufferAttribute
    tones: Float32Array
    fade: number[] | undefined
  }[] = []
  let previousMode: string | undefined, previousColor: T.Color | undefined, previousSkin: T.Color | undefined
  function add(fields: HairLayerSurface, name: string, edge: boolean = false): void {
    const obj = fields.mesh(name, edge ? edgeMat : mat)
    if (edge) obj.renderOrder = 2
    if (fields.wrap) {
      const n = obj.geometry.attributes.normal as T.BufferAttribute
      const a = new T.Vector3(),
        b = a.clone()
      for (let i = 0; i < fields.wrap; i++) {
        const j = n.count - fields.wrap + i
        a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, j)).normalize()
        n.setXYZ(i, a.x, a.y, a.z)
        n.setXYZ(j, a.x, a.y, a.z)
      }
    }
    const attr = obj.geometry.attributes.color as T.BufferAttribute
    const tones = new Float32Array(attr.count)
    for (let i = 0; i < tones.length; i++) tones[i] = attr.getX(i)
    layers.push({obj, edge, attr, tones, fade: fields.fade})
    root.add(obj)
  }
  function update({skin, hairColor, mode}: Pick<PortraitOptions, 'skin' | 'hairColor' | 'mode'>): void {
    const dirty = !previousColor?.equals(hairColor) || !previousSkin?.equals(skin) || previousMode !== mode
    if (!dirty) return
    const c = hairColor.toArray(),
      s = skin.toArray()
    for (const {obj, edge, attr, tones, fade} of layers) {
      // Bake to bounded linear vertex colours so the export and live renderer
      // share the same tapered cut even on very light or dark hair.
      if (mode === 'clay') {
        // GLB readers apply COLOR_0 whenever the attribute is present, even
        // when Three's source material does not enable vertex colours.
        attr.array.fill(1)
      } else {
        for (let i = 0; i < attr.count; i++) {
          const alpha = fade ? fade[i] : 0
          for (let j = 0; j < 3; j++) {
            attr.array[3 * i + j] = min(1, lerp(c[j] * tones[i], s[j] * (edge ? 0.67 : 0.77), alpha))
          }
        }
      }
      attr.needsUpdate = true
      obj.visible = !edge || mode === 'studio'
      obj.material = mode === 'clay' ? clay : edge ? edgeMat : mat
    }
    previousMode = mode
    previousColor = hairColor.clone()
    previousSkin = skin.clone()
  }
  return {add, update, root}
}

export function hair(
  data: PortraitSource,
  parent: T.Object3D,
): {update(options: PortraitOptions): void; dispose(): void} {
  const radius = scalpRadius(data),
    tex = silk(),
    normal = normalMap(tex)
  const mat = new T.MeshPhysicalMaterial({
    map: tex,
    normalMap: normal,
    vertexColors: true,
    roughness: 0.669,
    ior: 1.39,
    anisotropy: 0.39,
    anisotropyRotation: PI * 0.5,
    sheen: 1,
    sheenRoughness: 0.54,
  })
  mat.name = 'Combed hair'
  const clay = new T.MeshStandardMaterial({color: new T.Color(0.367, 0.365, 0.378), roughness: 0.72})
  clay.name = 'Hair sculpt'
  const edgeTex = fineMap()
  const edgeMat = new T.MeshStandardMaterial({
    map: edgeTex,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    roughness: 0.87,
  })
  edgeMat.name = 'Fine hairline'
  const choices: Record<string, ReturnType<typeof colourModel>> = {}
  const group = new T.Group()
  group.name = 'Hair'
  parent.add(group)
  let style: string | undefined
  function make(name: string): ReturnType<typeof colourModel> {
    const crop = name === 'crop',
      field = chart(radius, crop)
    const root = new T.Group()
    root.name = crop ? 'Swept crop' : 'Pinned bun'
    const model = colourModel(root, mat, edgeMat, clay)
    model.add(cap(field, crop), 'Hairline and crown')
    model.add(fringe(field, crop), 'Hairline', true)
    const detail = groom(field, crop)
    model.add(detail.locks, 'Swept locks')
    model.add(detail.edge, 'Hairline wisps')
    if (name === 'bun') model.add(chignon(field), 'Gathered chignon')
    return model
  }
  return {
    update(options: PortraitOptions): void {
      const {hair, hairColor} = options
      if (style !== hair) {
        group.clear()
        // Studio owns its entire hairstyle, including the hairline.
        if (hair === 'bun' || hair === 'crop') {
          if (!choices[hair]) choices[hair] = make(hair)
          group.add(choices[hair].root)
        }
        style = hair
      }
      // glTF has one colour factor for sheen, without a separate multiplier.
      mat.sheenColor.copy(hairColor).multiplyScalar(0.12)
      choices[hair]?.update(options)
    },
    dispose() {
      group.clear()
      for (const model of Object.values(choices)) model.root.traverse(o => (o as T.Mesh).geometry?.dispose())
      tex.dispose()
      normal.dispose()
      mat.dispose()
      clay.dispose()
      edgeMat.dispose()
      edgeTex.dispose()
    },
  }
}
