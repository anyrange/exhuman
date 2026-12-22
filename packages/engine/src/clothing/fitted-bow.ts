import {BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, Vector3} from 'three'
import {createGarmentMaterial, updateGarmentMaterial} from './shader.ts'
import type {GarmentItem} from '../types/state.ts'
import type {GarmentMaterialOptions} from '../types/damage.ts'
import type {BowSample, FittedBow, FittedFrame, FittedShell} from '../types/knit.ts'

type BowStripFn = (
  l: number,
  w: number,
  length: number,
  width: number,
  tail: boolean,
  fn: (u: number, v: number) => [number, number, number],
) => void

const {sin, cos, PI, exp} = Math
const vec = () => new Vector3()

// Millimetres in the attachment frame. Each strip doubles back into
// the knot. Pleats at the pinch spread into a softly rolled outer fold.
function fanLoop(strip: BowStripFn, s: number) {
  strip(52, 20, 86, 34, false, (u, v) => {
    const t = sin(PI * u),
      curl = sin(2 * PI * u),
      spread = v * (4 + 14 * t)
    const pleat = sin(5 * v + 0.43 * s + 2 * t) * (1 - t) * 1.3
    const corner = t ** 4 * Math.abs(v) ** 5
    return [
      s * (2 + (33 + s + 10 * v) * t - 2 * corner),
      spread - (9 + 3 * s) * t + 1.4 * curl - 1.4 * v * corner + 2.4 * t * (1 - t) * v,
      9 + 5 * curl + pleat + 2 * t + (2 * s * t - 2 * curl) * v - 2.8 * t * v * v - 1.7 * t * v ** 8,
    ]
  })
}
function fanTail(strip: BowStripFn, s: number) {
  const long = s > 0
  strip(long ? 66 : 40, 16, long ? 164 : 80, long ? 22 : 28, true, (u, v) => {
    const half = v * (4 + (long ? 6 : 9) * (1 - exp(-9 * u)))
    const twist = long ? 0.33 * sin(7 * u) - 0.06 : 0.36 * cos(5 * u)
    // Ease out of the knot and let the tail settle nearly vertically.
    // Motion comes from attachment lag, so the rest shape has no fixed crease.
    const x = long ? 21 * (1 - exp(-3 * u)) + 5 * sin(PI * u) : -18 * u - 1.8 * sin(PI * u)
    const swale = long ? 2.7 * sin(3 * PI * u - 0.2) : 2.3 * sin(2 * PI * u)
    const pinch = 1.2 * sin(PI * (v + 0.24)) * exp(-4 * u)
    return [
      s * 3 + x + half * cos(twist),
      -3 - (long ? 145 : 65) * u + half * (long ? 0.32 * exp(-3 * u) + 0.06 * cos(PI * u) : -0.12),
      5 + (long ? 11 : 8) * u + 5 * sin(PI * u) + half * sin(twist) - 1.3 * v * v + swale + pinch - 0.54 * v ** 10,
    ]
  })
}

export function makeBow(sign: number, item: GarmentItem, options?: GarmentMaterialOptions): FittedBow {
  const fan = !!item.regions.bow.fit.fan
  const samples: BowSample[] = [],
    indices: number[] = [],
    uv: number[] = [],
    selvage: number[] = [],
    shape: number[] = [],
    loose: number[] = [],
    geom = new BufferGeometry()
  const strip: BowStripFn = (l, w, length, width, tail, fn) => {
    const first = shape.length / 3
    // Sample the folded strips themselves so contact shade follows tail lag.
    const rows = Math.ceil(length / 12)
    for (let i = 0; i < rows; i++) {
      const row = Math.round(((i + 0.5) * l) / rows)
      samples.push({k: 3 * (first + row * (w + 1) + w / 2), radius: 0.001 * width * 0.92, tail})
    }
    for (let i = 0; i <= l; i++)
      for (let j = 0; j <= w; j++) {
        const u = i / l,
          v = (2 * j) / w - 1,
          k = first + i * (w + 1) + j
        if (i < l && j < w) indices.push(k, k + w + 1, k + 1, k + 1, k + w + 1, k + w + 2)
        // Nearest finished edge in metres, including the straight tail cut.
        selvage.push(0.001 * Math.min((1 - Math.abs(v)) * width * 0.5, tail ? (1 - u) * length : Infinity))
        shape.push(...fn(u, v))
        loose.push(tail ? u * u : 0)
        uv.push(u * length * 0.001, (v + 1) * width * 0.0005)
      }
  }
  for (const s of [-1, 1]) {
    if (fan) fanLoop(strip, s)
    else
      strip(40, 10, 62, 14, false, (u, v) => {
        const arch = sin(PI * u),
          curl = sin(2 * PI * u),
          half = v * (3.6 + 4.5 * arch)
        return [
          s * (2 + (27 + s) * arch - 0.24 * half),
          0.4 + (7 + s) * arch + 3.9 * curl + half,
          11 + 3.4 * arch + 4.4 * curl + (0.2 * curl - 0.45) * half - 0.85 * v * v,
        ]
      })
  }
  strip(24, 10, 28, 13, false, (u, v) => {
    const a = 2 * PI * u,
      r = 6.5 + 0.45 * cos(v * PI) + 0.32 * sin(2 * a)
    return [
      v * 5.5 + 0.74 * sin(a),
      r * cos(a) - 0.55 * v,
      10.5 + 0.89 * r * sin(a) - (fan ? 6 * Math.max(0, -sin(a)) ** 3 : 0),
    ]
  })
  const split = indices.length
  for (const s of [-1, 1]) {
    if (fan) fanTail(strip, s)
    else
      strip(34, 10, 72, 16, true, (u, v) => {
        const half = v * (3.3 + 4.6 * sin(1.85 * u)),
          twist = 0.47 * sin(4.75 * u + 0.58 * s)
        return [
          s * (1.8 + 16 * u + 5.1 * sin(u * PI)) + half * cos(twist),
          -2 - (65 + 7 * s) * u + 8 * (1 - Math.abs(v)) * u ** 9 + s * half * (0.23 - 0.4 * u),
          6.1 + 9.8 * u + 2.8 * sin(7.1 * u) + sin(twist) * half - 0.81 * v * v,
        ]
      })
  }
  const position = new Float32Array(shape.length)
  geom.setAttribute('position', new BufferAttribute(position, 3).setUsage(DynamicDrawUsage))
  geom.setAttribute('uv', new BufferAttribute(Float32Array.from(uv), 2))
  geom.setAttribute('edgeDistance', new BufferAttribute(Float32Array.from(selvage), 1))
  for (const key of ['damage', 'lift', 'strain', 'contact'])
    geom.setAttribute(key, new BufferAttribute(new Float32Array(loose.length), 1))
  geom.setIndex(indices)
  geom.addGroup(0, split, 0)
  geom.addGroup(split, indices.length - split, 1)
  const names = ['bow', 'tails']
  const material = names.map(region =>
    createGarmentMaterial(item.regions[region].material, {...options, region, type: 'ribbon'}),
  )
  const mesh = new Mesh(geom, material)
  mesh.name = 'Ribbon tie · ' + (sign > 0 ? 'Left' : 'Right')
  mesh.castShadow = mesh.receiveShadow = true
  mesh.renderOrder = 4
  mesh.frustumCulled = false
  const root = vec(),
    out = vec(),
    up = vec(),
    tangent = vec(),
    w = vec(),
    tmp = vec(),
    last = vec(),
    lag = vec(),
    velocity = vec()
  let started = false,
    supports: {i: number; weight: number}[] = [],
    id = 0,
    lastShell: FittedShell | undefined,
    lastTurn: number | undefined
  function bind(shell: FittedShell, turn: number) {
    const {
      ref,
      h,
      count,
      settings: {edge, width},
    } = shell
    const middle = edge - width * 0.5
    let cx = 0,
      cz = 0,
      m = 0
    for (let i = 0; i < count; i++)
      if (ref[3 * i] * sign > 0 && Math.abs(h[i] - middle) < width * 0.5001) {
        cx += ref[3 * i]
        cz += ref[3 * i + 2]
        m++
      }
    if (!m) return false
    cx /= m
    cz /= m
    const a = (turn * PI) / 180
    let best = Infinity
    supports = []
    for (let i = 0; i < count; i++) {
      if (ref[i * 3] * sign <= 0 || Math.abs(h[i] - middle) > width * 0.5001) continue
      const angle = Math.atan2(ref[3 * i] - cx, ref[3 * i + 2] - cz)
      const d = (1 - cos(angle - a)) * 0.013 + (h[i] - middle) ** 2
      if (d < best) {
        best = d
        id = i
      }
      if (d < 0.00045) supports.push({i, weight: exp(-d / 0.000064)})
    }
    if (!supports.length) supports.push({i: id, weight: 1})
    lastShell = shell
    lastTurn = turn
    return true
  }
  function update(
    shell: FittedShell,
    item: GarmentItem,
    frame: FittedFrame,
    dt: number,
    diagnostic: string,
    axis: Vector3,
  ) {
    const {fit} = item.regions.bow
    const turn = ((fit.turn as number | undefined) ?? 0) * sign
    if (lastShell !== shell || turn !== lastTurn) mesh.visible = bind(shell, turn)
    if (!mesh.visible) return
    for (let i = 0; i < 2; i++) {
      const region = names[i]
      updateGarmentMaterial(material[i], item.regions[region].material, {region, type: 'ribbon', diagnostic})
      material[i].side = DoubleSide
    }
    root.set(0, 0, 0)
    out.set(0, 0, 0)
    let sum = 0
    for (const {i, weight} of supports) {
      root.addScaledVector(tmp.fromArray(shell.attrs.position, i * 3), weight)
      out.addScaledVector(tmp.fromArray(shell.normal, i * 3), weight)
      sum += weight
    }
    out.normalize()
    root.multiplyScalar(1 / sum).addScaledVector(out, 0.001)
    up.copy(axis).normalize().negate()
    tangent.crossVectors(up, out).normalize()
    up.crossVectors(out, tangent).normalize()
    // Inertial lag follows the actual attachment, so sliding the band or
    // changing pose drives the tails, and a still bow settles completely.
    if (started) lag.add(tmp.subVectors(last, root)).clampLength(0, 0.03)
    last.copy(root)
    started = true
    const steps = Math.ceil(dt * 120)
    for (let i = 0; i < steps; i++) {
      const t = dt / steps
      velocity.addScaledVector(lag, -124 * t).multiplyScalar(exp(-9 * t))
      lag.addScaledVector(velocity, t)
    }
    const dx = lag.dot(tangent),
      dy = lag.dot(up),
      dz = Math.max(-0.005, lag.dot(out))
    const scale = (fit.scale as number) * 0.00001 * (fan ? 1.1 : 1)
    for (let i = 0, k = 0; i < loose.length; i++, k += 3) {
      w.copy(root)
      w.addScaledVector(tangent, shape[k] * scale + loose[i] * dx)
      w.addScaledVector(up, (shape[k + 1] + (fan ? 3 : 0)) * scale + loose[i] * dy * 0.4)
      w.addScaledVector(out, shape[k + 2] * scale + loose[i] * (dz + 0.75 * Math.abs(dy))).toArray(position, k)
    }
    geom.attributes.position.needsUpdate = true
    geom.computeVertexNormals()
    geom.computeBoundingSphere()
  }
  return {
    mesh,
    sign,
    fan,
    update,
    samples,
    get id() {
      return id
    },
    get active() {
      return lag.lengthSq() > 1e-9 || velocity.lengthSq() > 1e-7
    },
    reset() {
      lag.set(0, 0, 0)
      velocity.set(0, 0, 0)
      started = false
    },
    dispose() {
      geom.dispose()
      for (const m of material) m.dispose()
    },
  }
}
