import {previewSurfaceMesh} from '../clothing/preview-geometry.ts'
import * as T from 'three'
import {bedResponse, enamelMaps} from './toe-enamel.ts'
import {enamelLight} from './enamel-light.ts'
import {bedTriangles, bedHeight, fitBedRim, clearBed, fitLivingFold} from './nail-bed.ts'
import {nailContact, shadeNail} from './nail-contact.ts'
import {seatPlate} from './nail-seat.ts'
import {beds} from './nails.ts'
import {controlsFor, toes} from './controls.ts'
import {smooth} from '../math/mesh.ts'
import type {
  CreatorToeSkin,
  ToeBedMap,
  ToePlateBody,
  ToePlateEntry,
  ToePlateOptions,
  ToePlates,
  ToePlateShape,
  ToePlateSync,
  ToeVisibility,
} from '../types/feet.ts'
import type {DetailValues, DigitControlValues, DigitValues, NailedBody, NailLook} from '../types/hands.ts'

const fitted = new WeakMap<NailedBody, ToeBedMap[]>(),
  attachments = new WeakMap<T.Object3D, ToePlates>()
const V = T.Vector3
const sat = (x: number) => Math.min(1, Math.max(0, x))
const sides: ('left' | 'right')[] = ['left', 'right']

// Fit a smooth second-order surface to each canonical nail bed. We store only
// the projection weights, so a new body shape uses its own metric curvature.
// The distal overhang is excluded because those vertices turn sharply plantar.
function coefficients(samples: {k: number; b: number[]}[]): number[][] {
  const n = 6
  const a = Array.from({length: n}, (_, i) => [
    ...Array.from({length: n}, (_, j) => samples.reduce((s, p) => s + p.b[i] * p.b[j], 0)),
    ...samples.map(p => p.b[i]),
  ])
  for (let i = 0; i < n; i++) {
    const scale = a[i][i]
    if (scale < 1e-8) throw Error('Insufficient nail bed samples')
    for (let j = i; j < a[i].length; j++) a[i][j] /= scale
    for (let k = 0; k < n; k++)
      if (k !== i) {
        const factor = a[k][i]
        for (let j = i; j < a[k].length; j++) a[k][j] -= a[i][j] * factor
      }
  }
  return a.map(row => row.slice(n))
}
function registration(body: NailedBody): ToeBedMap[] {
  if (fitted.has(body)) return fitted.get(body)!
  const {anchor, jointNames, offsets, jointIds, jointBase, jointRotation, nailMask} = body as ToePlateBody
  const maps: ToeBedMap[] = []
  for (const side of sides)
    for (const id of toes) {
      const sign = side === 'left' ? 1 : -1
      const name = id + '_02',
        joint = jointNames.indexOf(name + (sign === 1 ? '_l' : '_r'))
      const center = new V().fromArray(jointBase, 3 * joint).multiplyScalar(0.01)
      const inv = new T.Quaternion().fromArray(jointRotation, joint * 4).conjugate()
      const [lo, hi, x, r] = beds[name],
        samples: {k: number; b: number[]}[] = [],
        mask: number[] = [],
        pad: number[] = []
      const p = new V()
      for (let i = 0; i < nailMask.length; i++) {
        if (jointIds[offsets[i]] !== joint) continue
        if (!nailMask[i]) {
          pad.push(i)
          continue
        }
        mask.push(i)
        p.fromArray(anchor, i * 3)
          .sub(center)
          .applyQuaternion(inv)
          .multiplyScalar(1000 * sign)
        const u = (sign * (p.z - x)) / r,
          v = (2 * (p.x - lo)) / (hi - lo) - 1
        if (v < -0.87 || v > 0.54 || Math.abs(u) > 0.9 || nailMask[i] < 0.35) continue
        samples.push({k: i * 3, b: [1, u, v, u * u, u * v, v * v]})
      }
      maps.push({id, side, sign, mask, pad, indices: samples.map(p => p.k), weights: coefficients(samples)})
    }
  bedTriangles(body, maps)
  fitted.set(body, maps)
  return maps
}
function measure(map: ToeBedMap, positions: ArrayLike<number>, out: T.Vector3[]): T.Vector3[] {
  for (let i = 0; i < out.length; i++) {
    const w = map.weights[i],
      v = out[i].set(0, 0, 0)
    for (let j = 0; j < w.length; j++) {
      const k = map.indices[j]
      v.x += w[j] * positions[k]
      v.y += w[j] * positions[k + 1]
      v.z += w[j] * positions[k + 2]
    }
  }
  return out
}
function frame([o, x, y]: T.Vector3[], matrix: T.Matrix4): T.Matrix4 {
  x.normalize()
  y.addScaledVector(x, -x.dot(y)).normalize()
  return matrix.makeBasis(x, y, new V().crossVectors(x, y)).setPosition(o)
}
// Match the linear-light complexion adjustment in foot-skin.js. The plate
// sits outside the skin shader, and applied polish carries its own color.
function footTone(color: T.Color, detail: DetailValues | undefined, id: string, amount: number): T.Color {
  // A living fold follows the full skin adjustment. The translucent
  // nail bed shows a smaller share through the overlying keratin.
  const warm = (detail?.[id + 'Warmth'] ?? 0) * 0.01 * amount
  const local = (detail?.[id + 'Lightness'] ?? 0) * amount
  const saturation = (detail?.saturation ?? 0) * 0.0063
  const light = 2 ** (((detail?.lightness ?? 0) + local) * 0.01)
  const grey = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b
  const channel = (x: number) => Math.max(0, x + (x - grey) * saturation) * light
  const red = warm > 0 ? 0.071 : -0.02,
    green = warm > 0 ? -0.204 : -0.145,
    blue = warm > 0 ? -0.164 : -0.097
  return color.setRGB(
    channel(color.r) * (1 + red * warm),
    channel(color.g) * (1 + green * warm),
    channel(color.b) * (1 + blue * warm),
  )
}
function plateShape(
  map: ToeBedMap,
  rest: ArrayLike<number>,
  c: DigitControlValues,
  visibility: ToeVisibility,
): ToePlateShape {
  const {id, sign} = map,
    big = id === 'bigtoe'
  const q = (k: string) => c[id + 'Nail' + k] ?? 0
  const fit = measure(
    map,
    rest,
    Array.from({length: 6}, () => new V()),
  )
  const [, across, axial] = fit
  const x = across.clone().normalize(),
    y = axial.clone().addScaledVector(x, -axial.dot(x)).normalize()
  const z = new V().crossVectors(x, y),
    width = across.length(),
    half = axial.dot(y)
  const xx = fit[3].dot(z),
    xy = fit[4].dot(z),
    yy = fit[5].dot(z)
  const extension = q('Edge'),
    overhang = Math.max(0, extension) * 0.001
  const edge = (Math.min(0, extension) + (big ? 0.95 : 0.6)) * 0.001
  const thick = (q('Thickness') + (big ? 0.56 : 0.4)) * 0.001
  const tilt = (sign * q('Tilt') * Math.PI) / 180
  const arch = q('Arch') * 0.01,
    curve = q('Curve') * 0.01
  const rounding = q('Corners') * 0.003
  const taper = 0.23 * smooth(0.36, 0.54, 0.46 + rounding)
  const fold = 1 + (c.toePlateFold ?? 0) * 0.01
  const seated = map.padFaces?.length ? sat(q('Seat') * 0.01) : 0
  const definition = 0.01 * (c.toePlateContact ?? 0)
  const transmission = 0.01 * (c.toePlateTranslucency ?? 0)
  const ivory = 0.01 * (c.toePlateIvory ?? 0)
  const satin = 0.01 * (c.toePlateSatin ?? 0)
  const vertex: number[] = [],
    tri: number[] = [],
    colors: number[] = [],
    weights: number[] = [],
    blend: number[] = [],
    uv: number[] = []
  const phase = toes.indexOf(id) + Number(sign < 0) * 5
  function add(a: number, b: number, h: number, shade = 1, edgeMix = 0, skin = 0, moon = 0, softness = 0) {
    vertex.push(a, b, h)
    // Preserve physical texel size while the bed width, tilt and aspect vary.
    uv.push(a / 0.024 + 0.5 + phase * 0.381966, b / 0.024 + 0.5 + phase * 0.271828)
    weights.push(shade, edgeMix, skin, moon)
    blend.push(softness)
    colors.push(0, 0, 0)
  }
  const N = 56
  const profile: number[][] = []
  for (let i = 0; i < N; i++) {
    const angle = (i * Math.PI * 2) / N
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    const power = Math.min(0.95, Math.max(0.27, (dy < 0 ? 0.65 : 0.46) + rounding))
    // Polar sampling keeps the cuticle taper from crossing a single
    // long triangle where the sides transition to the free edge.
    const r = (Math.abs(dx) ** (2 / power) + Math.abs(dy) ** (2 / power)) ** (-power / 2)
    const u = dx * r,
      v = dy * r
    // Fit a gently asymmetric cuticle and soften the two distal
    // corners independently. The sign follows the toe, not the camera.
    const side = u * sign,
      root = smooth(0.06, 0.85, -v)
    const skew = 0.046 * side * (big ? 1 : -0.64)
    profile.push([u * (1 - 0.044 * root), v * (1 + skew * root - 0.042 * side * side * smooth(0, 0.86, v))])
  }
  // The side wall extends into the toe proximally, closing the slight
  // cavity under the plate. Only the distal rim carries a light free edge.
  const plateRows: number[] = [],
    foldRows: number[] = []
  const samples: T.Vector3[] = []
  const sideShift = -sign * q('Lateral') * 0.001,
    tipShift = q('Axial') * 0.001
  const shifted = sideShift || tipShift
  const height = bedHeight(shifted ? map.padFaces : map.faces, rest, fit[0], x, y, z, samples)
  // At a strong side bend the fitted crown can sit asymmetrically
  // on the pad. Recover the available width on each side of the bed
  // before fitting height, keeping the full plate on supported skin.
  const target = width * 0.85,
    margin = 0.0004
  function sideSpan(direction: number): number {
    if (!height) return target
    let span = target
    for (const y of [-0.35 * half, 0, 0.35 * half]) {
      if (Number.isFinite(height(direction * (span + margin), y))) continue
      let lo = 0,
        hi = span + margin
      for (let j = 0; j < 9; j++) {
        const mid = 0.5 * (lo + hi)
        if (Number.isFinite(height(direction * mid, y))) lo = mid
        else hi = mid
      }
      span = Math.max(0.2 * target, lo - margin)
    }
    return span
  }
  const left = sideSpan(-1),
    right = sideSpan(1)
  const mid = (right - left) * 0.5,
    widthScale = (left + right) / (2 * target)
  // Trim both sides in the plate frame before tilt. Leave the measured
  // pad, crown and longitudinal profile intact, even on very small toes.
  const inset = Math.min(0.25, (2 * Math.max(0, q('Inset')) * 0.001) / (left + right))
  const plateWidth = width * (1 - inset)
  // The visible end of the nail bed need not be parallel to the trimmed
  // edge. Express its width and tilt in the plate's own coordinate system.
  const bandShift = q('Band') * 0.001
  const bandSlope = -sign * Math.tan((q('BandTilt') * Math.PI) / 180) * plateWidth
  let center = mid,
    along = 0
  // Move the plate in its own tangent plane, not in world or view space.
  // Constrain its footprint before fitting the rim. The trimmed edge may
  // project beyond the pad, while the root and both flanks need support.
  // Limit the added distance to the pad relative to the neutral
  // shoulder. Check the free edge slightly inboard of its overhang.
  const limits: number[] = []
  function fits(fraction: number): boolean {
    center = mid + fraction * sideShift
    along = fraction * tipShift
    for (let i = 0; i < N; i++) {
      const p = surface(i, profile[i][1] > 0.48 ? 0.85 : 0.96, 'shoulder', 1, 0)
      const gap = p.h - height!(p.x, p.y)
      if (!fraction) {
        limits[i] = Math.max(0.00129, Number.isFinite(gap) ? gap + 0.00031 : 0)
        continue
      }
      if (!Number.isFinite(gap) || gap > limits[i] || gap < -0.00058) return false
    }
    return true
  }
  if (shifted && height) {
    fits(0)
    if (!fits(1)) {
      let lo = 0,
        hi = 1
      for (let j = 0; j < 8; j++) {
        const step = 0.5 * (lo + hi)
        if (fits(step)) lo = step
        else hi = step
      }
      center = mid + lo * sideShift
      along = lo * tipShift
    }
  }
  const span = smooth(0.004, 0.007, 0.5 * (left + right))
  const exposed = smooth(-0.38, 1.1, extension)
  const base = xx * (center / width) ** 2 + xy * (center / width) * (along / half) + yy * (along / half) ** 2
  let clearance = 0
  function surface(i: number, r: number, part: string, scale: number, extra: number) {
    const [sx, sy] = profile[i]
    const distal = sat((sy - 0.22) * 2.2),
      fade = 1 - sat((sy - 0.02) * 2.6)
    const radius = part === 'fold' ? 1 + (r - 1) * fade * Math.min(0.64, 0.0027 / width) : r
    const u = radius * sx * 0.85,
      t = radius * sy
    const a = scale * u * plateWidth
    const b = scale * (half * (t * 0.79 - 0.005 - taper * distal * u * u) + edge * sat(t)) + extra * sat(t)
    const X = center + widthScale * (a * Math.cos(tilt) - b * Math.sin(tilt))
    const Y = along + a * Math.sin(tilt) + b * Math.cos(tilt)
    const U = X / width,
      W = Y / half
    const crown = xx * U * U + xy * U * W + yy * W * W
    const lift = width * 0.15 * arch * (1 - u * u) + half * 0.085 * curve * (1 - t * t)
    const depth = thick * (0.82 + 0.18 * radius) + 0.00008
    const seat = smooth(0.49, 1, t) * Math.min(0.00021, 0.48 * thick) * (1 - smooth(0.1, 1, extension))
    const recess = smooth(0.54, 0.99, radius) * (0.00013 + 0.0001 * smooth(0, 0.9, -t)) * fade
    const h = crown + depth + lift - 0.00009 * radius ** 4 - seat - recess * Math.min(fold, 1)
    return {x: X, y: Y, h, free: distal, u, t, fade}
  }
  const rim = fitBedRim(profile, (i, scale) => surface(i, 0.96, 'shoulder', scale, 0), height)
  function ring(r: number, drop: number, shade: number, part: string, join = true): void {
    const start = vertex.length / 3
    if (part === 'fold') foldRows.push(start)
    else if (r >= 0.56 && drop < 1) plateRows.push(start)
    for (let i = 0; i < N; i++) {
      const {x: X, y: Y, h, free: distal, u, t, fade} = surface(i, r, part, rim?.[i].scale ?? 1, overhang)
      const offset = rim?.[i].lift ?? 0
      const H = h + clearance + offset * (offset < 0 ? Math.min(1, (r / 0.986) ** 4) : smooth(0.29, 0.95, r))
      if (part === 'fold') {
        const crest = drop > 0 ? Math.min(1, drop / 0.3) : 0
        const raise = 0.00057 * drop * Math.min(1.45, fold) * fade
        // Low folds nest below the enamel shoulder. Keep the supple
        // outer skin from forming a second glossy outline, especially
        // where the side wall tapers away from the growing edge.
        const seat = 0.00036 * (1 - smooth(0.55, 1.52, fold)) * (1 + 0.5 * (1 - fade))
        let Z = H + raise - 0.0001 - seat
        // Blend the living rim into the measured skin. Turn its last
        // row and both ends inward so no open skirt sticks out in
        // profile when an adjacent toe compresses the side wall.
        if (height) {
          const bed = height(X, Y)
          // Follow the measured pad down the side wall. Otherwise the
          // rolled edge can end as a flat vertical strip in profile.
          const ridge = 0.000035 + 0.00014 * smooth(0.4, 1.7, fold)
          const relief = ridge * smooth(0, 0.89, fade) - 0.00178 * smooth(1.045, 1.19, r) - 0.00036 * (1 - fade)
          if (Number.isFinite(bed)) Z = Math.min(Z, bed + relief)
        }
        const end = Math.max(smooth(1.13, 1.21, r), smooth(0.84, 0.03, fade))
        const tuck = 1 - end * (shifted ? 0.39 : 0.18) - 0.045 * smooth(-0.36, 0.32, profile[i][1])
        let u = X * tuck + (center - mid) * (1 - tuck),
          v = Y * tuck + along * (1 - tuck)
        Z -= 0.00084 * end
        // Only the buried return needs this correction. Translate
        // it toward the local pad if it misses a steep side wall.
        if (shifted && height && end > 0.98) {
          let h = height(u, v)
          for (let k = 0; k < 8 && !Number.isFinite(h); k++) {
            u += 0.074 * (center - u)
            v += 0.074 * (along - v)
            h = height(u, v)
          }
          if (Number.isFinite(h)) Z = Math.min(Z, h - 0.00068)
        }
        add(u, v, Z, shade, -1, 0, 0, 0.5 + 0.31 * (1 - crest))
      } else {
        // The pink bed ends across the distal part of the plate. A radial
        // mask here would draw a white outline around both side walls.
        const border = t + 0.16 * u * u + 0.038 * u * sign + 0.054 * extension
        // The bed shows through the clipped lip. An unsupported tip
        // retains a more opaque band with a distinct inner boundary.
        const start = 0.73 + 0.09 * transmission - 0.13 * seated * span,
          end = 0.98 - 0.025 * transmission - 0.058 * seated * span
        const opacity =
          (0.65 + 0.35 * smooth(-0.42, 0.7, extension)) *
          (1 - transmission * (0.81 - 0.41 * exposed - 0.12 * seated * span))
        const edgeMask = smooth(start, end, border) * opacity
        const shift = (bandShift + bandSlope * u) / Math.max(0.001, 0.79 * half)
        const free = shift
          ? smooth(start, end, border + smooth(0.1, 0.45, t) * Math.max(-0.38, Math.min(0.45, shift))) * opacity
          : edgeMask
        const root = smooth(0.48, 1, -t)
        const wall = smooth(0.4, 0.86, Math.abs(u))
        const skin = Math.max(0.87 * wall, 0.95 * root) * (1 - free)
        // A faint, off-centre crescent follows the cuticle. The warm bed
        // shows most strongly just before the plate clears the toe.
        const base = smooth(0.2, 0.48, -t - 0.72 * u * u + 0.1 * u * sign) * (1 - root)
        const flush = smooth(0.21, 0.66, t) * (1 - free)
        const moon = (big ? 0.7 : 0.28) * base - 0.31 * flush
        // A clipped edge sits nearly flush with its bed. Round the
        // normal into that surface as the exposed length approaches zero.
        const lip = 0.54 * (1 - smooth(0.1, 1.6, extension))
        const soft = smooth(0.88, 1, r) * (0.74 * (1 - edgeMask) + lip * edgeMask)
        // Soften the grazing reflection where the bevel meets skin.
        const wrap = definition * smooth(0.91, 1, r) * (0.26 + 0.35 * distal)
        add(X, Y, H - drop * thick * (1 + 1.45 * (1 - distal)), shade, free, skin, moon, soft + (1 - soft) * wrap)
      }
    }
    if (!join) return
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N,
        a = start + i,
        b = start + j
      if (part !== 'fold' || profile[i][1] < 0.41) tri.push(a - N, a, b)
      if (part !== 'fold' || profile[j][1] < 0.41) tri.push(b, b - N, a - N)
    }
  }
  add(center, along, base + thick * 0.82 + 0.00008 + width * 0.15 * arch + half * 0.085 * curve)
  ring(0.2, 0, 1, 'top', false)
  for (let i = 0; i < N; i++) tri.push(0, 1 + i, 1 + ((i + 1) % N))
  for (const radius of [0.39, 0.56, 0.72, 0.84, 0.91]) ring(radius, 0, 1, 'top')
  const shoulder = vertex.length / 3
  ring(0.96, 0, 1, 'shoulder')
  clearance = clearBed(vertex, tri, height, samples)
  if (clearance) for (let i = 2; i < vertex.length; i += 3) vertex[i] += clearance
  ring(0.99, 0.085, 0.99, 'top')
  ring(1, 0.36, 0.96, 'top')
  ring(0.997, 0.9, 0.94, 'top')
  ring(0.975, 1.1, 0.89, 'top')
  ring(0.56, 1.1, 0.83, 'top')
  const back = vertex.length / 3
  add(center, along, base - thick)
  for (let i = 0; i < N; i++) tri.push(back, back - N + ((i + 1) % N), back - N + i)
  const split = tri.length
  if (fold > 0) {
    ring(0.968, -0.45, 0.8, 'fold', false)
    ring(0.991, 0.025, 0.83, 'fold')
    ring(1.012, 0.17, 0.91, 'fold')
    ring(1.046, 0.29, 1, 'fold')
    ring(1.09, 0.24, 1, 'fold')
    ring(1.14, 0.06, 0.99, 'fold')
    ring(1.21, -0.78, 0.97, 'fold')
  }
  // Estimate visibility across each radial section AFTER seating the
  // plate. Measure height above the local bed so a curved nail alone
  // cannot cast a false shadow. Both banks shade the bottom of the fold.
  let occlusion: Float32Array | undefined
  function foldOcclusion(): Float32Array {
    const shadow = new Float32Array(vertex.length / 3)
    const relief = Float32Array.from(shadow, (_, i) => {
      const u = vertex[3 * i] / width,
        v = vertex[3 * i + 1] / half
      return vertex[3 * i + 2] - (xx * u * u + xy * u * v + yy * v * v)
    })
    for (let j = 0; j < N; j++) {
      const closed = (1 - smooth(-0.04, 0.4, profile[j][1])) * (0.65 + 0.35 * Math.abs(profile[j][0]))
      if (!closed) continue
      const plate = plateRows.map(row => row + j),
        skin = foldRows.map(row => row + j)
      function horizon(i: number, bank: number[]): number {
        const h = relief[i]
        let highest = 0
        for (const k of bank) {
          const dz = relief[k] - h
          if (dz <= 0) continue
          const dx = vertex[3 * k] - vertex[3 * i],
            dy = vertex[3 * k + 1] - vertex[3 * i + 1]
          const r2 = dx * dx + dy * dy
          // Finite reach avoids tinting the exposed face of the plate.
          const view = dz / Math.sqrt(r2 + dz * dz + 1e-8) / (1 + r2 / 1.44e-6)
          highest = Math.max(highest, view)
        }
        return highest
      }
      for (const i of plate) shadow[i] = closed * horizon(i, skin)
      for (const i of skin) shadow[i] = closed * 0.5 * (horizon(i, plate) + horizon(i, skin))
    }
    return shadow
  }
  const geo = new T.BufferGeometry()
  if (seated) {
    // Preserve the optical depth of the groove when lowering the plate.
    if (foldRows.length) occlusion = foldOcclusion()
    seatPlate(geo, seated, vertex, tri, shoulder + N, N)
  }
  geo.setAttribute('position', new T.Float32BufferAttribute(vertex, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(tri)
  geo.computeVertexNormals()
  // Where the plate passes into living skin, use the fitted bed's tangent
  // to soften the submillimetre crease. Keep the exposed free edge sharp.
  const normal = geo.attributes.normal,
    n = new V(),
    bedNormal = new V()
  for (let i = 0; i < blend.length; i++)
    if (blend[i]) {
      const u = vertex[3 * i] / width,
        v = vertex[3 * i + 1] / half
      bedNormal.set(-(2 * xx * u + xy * v) / width, -(xy * u + 2 * yy * v) / half, 1).normalize()
      n.fromBufferAttribute(normal, i).lerp(bedNormal, blend[i]).normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
  geo.addGroup(0, split, 0)
  if (split < tri.length) geo.addGroup(split, tri.length - split, 1)
  // Cache shape-dependent shading. A negative edge mix marks the cuticle
  // so a local skin edit can repaint both materials on the same geometry.
  const shadow = nailContact({
    map,
    rest,
    origin: fit[0],
    x,
    y,
    z,
    vertex,
    profile,
    shoulder,
    visibility,
    definition,
    span,
  })
  const contact = new T.BufferAttribute(new Float32Array(vertex.length), 3)
  geo.setAttribute('nailContact', contact)
  const gloss = (c.toePlateGloss ?? 0) * 0.01
  function paint(look: NailLook, enamel: T.MeshPhysicalMaterial, load: number): void {
    const creator = (look.skinSource === 'creator' && look.creatorSkin?.Skin) as CreatorToeSkin | false | undefined
    const local = c.toePlateTint > 0,
      own = local && q('Paint')
    const polish = own
      ? new T.Color().setHex(own - 1, T.SRGBColorSpace)
      : local
        ? new T.Color().setRGB(c.toePlateRed / 255, c.toePlateGreen / 255, c.toePlateBlue / 255, T.SRGBColorSpace)
        : creator
          ? new T.Color().fromArray(creator.ToenailTintColor)
          : new T.Color(look.nailColor ?? '#edc5b7')
    const tint = sat(
      (local ? c.toePlateTint * 0.01 : creator ? creator.ToenailTintIntensity : (look.nailTint ?? 18) * 0.01) +
        q('Polish') * 0.01,
    )
    const detail = look.footDetail?.[map.side]
    const skin = new T.Color(look.skin ?? '#e7bbaa')
    const lip = footTone(skin.clone().multiply(new T.Color(1.02, 0.9, 0.86)), detail, id, 1)
    const blush = (detail?.cuticleWarmth ?? 0) * 0.01
    lip.multiply(new T.Color(1 + 0.07 * blush, 1 - 0.2 * blush, 1 - 0.16 * blush))
    const shadeFold = foldRows.length && sat((detail?.nailOcclusion ?? 0) * 0.01)
    if (shadeFold) occlusion ??= foldOcclusion()
    const amount = shadeFold * smooth(0, 0.55, fold)
    shadow(amount)
    // The fold shades the sides and root. The outer bevel also loses
    // some reflected light where it turns away beneath the free tip.
    contact.array.fill(0)
    function attenuate(i: number, depth: number): void {
      contact.setXYZ(
        i,
        depth * (1 - 0.36 * definition),
        depth * (1 + 0.02 * definition),
        depth * (1 + 0.12 * definition),
      )
    }
    if (amount)
      for (let j = 0; j < N; j++) {
        const [u, t] = profile[j]
        const flank = (0.5 + 0.5 * smooth(0.4, 0.85, Math.abs(u))) * (1 - smooth(0.53, 0.96, t))
        const groove = (0.45 + 1.5 * span) * flank
        const bevel = (0.2 + 0.65 * exposed) * smooth(0.35, 0.85, t)
        const side = (1 - smooth(0.04, 0.56, t)) * 0.62 + (1 - smooth(0.56, 0.97, t)) * 0.28
        for (const row of plateRows) {
          const w = smooth(plateRows[0], shoulder, row)
          const wall = 1 - 0.53 * smooth(shoulder, plateRows.at(-1)!, row)
          const inner = smooth(shoulder - 2 * N, shoulder + N, row) * groove
          const outer = smooth(shoulder - N, shoulder + 2 * N, row) * bevel
          const base = side * w * wall + 0.64 * occlusion![row + j]
          attenuate(row + j, amount * ((1 - 0.44 * definition) * base + definition * (inner + outer)))
        }
        for (const row of foldRows) {
          const inward = 1 - smooth(foldRows[1], foldRows[4], row)
          const base = side * 0.45 * inward + (0.15 + 0.46 * inward) * occlusion![row + j]
          attenuate(row + j, amount * ((1 - 0.44 * definition) * base + 0.53 * definition * groove * inward))
        }
      }
    // Block the grazing glint from the underside of a seated free edge.
    if (seated)
      for (let j = 0; j < N; j++) {
        const edge = seated * smooth(0.1, 0.68, profile[j][1])
        if (!edge) continue
        for (let row = shoulder + 3 * N; row <= shoulder + 4 * N; row += N) {
          const i = row + j
          const depth = contact.getY(i) + edge * (row === shoulder + 3 * N ? 0.58 : 1.6)
          contact.setXYZ(i, depth, depth, depth)
        }
      }
    contact.needsUpdate = true
    const bare = 1 - tint
    const nail = footTone(skin.lerp(new T.Color('#efbbac'), 0.36), detail, id, 0.38)
    const scatter = nail.clone().multiply(new T.Color(1.16, 1.26, 1.29))
    const bed = bedResponse(nail.clone().multiply(new T.Color(0.92, 0.69, 0.75)), scatter, thick * 1000, load)
    const moon = nail.clone().multiply(new T.Color(1.38, 1.58, 1.65))
    const matte = sat(-2 * gloss)
    const free = nail.clone().lerp(new T.Color('#fff3df'), 0.76 * (1 - 0.31 * matte))
    // Give the exposed keratin a soft ivory tint before applying polish.
    // Leave the living fold uncovered and opaque polish independent of it.
    if (ivory) free.multiply(new T.Color(1 - 0.24 * ivory, 1 - 0.154 * ivory, 1 - 0.4 * ivory))
    free.lerp(polish, tint)
    const attr = geo.attributes.color
    const color = new T.Color()
    for (let i = 0; i < weights.length; i += 4) {
      if (weights[i + 1] < 0) color.copy(lip)
      else
        color
          .copy(bed)
          .lerp(moon, weights[i + 3])
          .lerp(polish, tint)
          .lerp(lip, weights[i + 2] * (1 - tint * tint))
          .lerp(free, weights[i + 1])
      // Light loss is neutral. Allow only a small amount of warmer
      // return on the skin side of the recess, never on the enamel.
      const depth = shadeFold && occlusion![i / 4] * shadeFold * (weights[i + 1] < 0 ? 0.68 : 1)
      if (depth) {
        color.multiplyScalar(Math.exp(-1.53 * depth))
        if (weights[i + 1] < 0) color.r *= 1 + 0.07 * depth
      }
      color.multiplyScalar(weights[i])
      attr.setXYZ(i / 4, color.r, color.g, color.b)
    }
    attr.needsUpdate = true
    enamel.normalScale.setScalar(0.13 + 0.56 * bare)
    const rough = sat((creator ? creator.ToenailRoughness : 0.39 - 0.14 * tint) - 0.26 * gloss + 0.15 * matte)
    // Spread the highlight across both lobes. Tinted lacquer retains
    // a broader clearcoat reflection than the bare plate.
    const polishWeight = smooth(0.02, 0.32, tint)
    const original = sat(0.34 + 0.54 * tint + gloss) * (1 - 0.85 * matte)
    const broad = sat(0.2 + 1.72 * tint + gloss) * polishWeight
    const coat = original + satin * (broad - original)
    enamel.specularIntensity = 1 - 0.38 * satin * (1 - polishWeight)
    enamel.roughness = sat(rough + satin * (0.1 + 0.08 * polishWeight))
    if (coat > 0 !== enamel.clearcoat > 0) enamel.needsUpdate = true
    enamel.clearcoat = coat
    enamel.clearcoatRoughness = sat(0.19 - 0.046 * tint - 0.14 * gloss + 0.22 * matte + 0.34 * satin)
    enamel.metalness = creator ? creator.ToenailMetallic : 0
  }
  const conform = fitLivingFold(height, foldRows, N, geo.attributes.position as T.BufferAttribute)
  return {geo, paint, shadow, conform}
}

export function disposeToePlates(mesh: T.Object3D): void {
  attachments.get(mesh)?.dispose()
}

export function createToePlates({
  body,
  mesh,
  rest,
  look = {},
  digits = {},
  geometry = mesh.geometry,
  enabled,
}: ToePlateOptions): ToePlates {
  disposeToePlates(mesh)
  const features = geometry.attributes.features
  const group = new T.Group()
  group.name = 'Toe nail plates'
  group.userData.footDetail = true
  const plates: ToePlateEntry[] = [],
    prior: [number, number][] = []
  const light = enamelLight()
  const layer = new T.MeshStandardMaterial({name: 'Nail folds', roughness: 0.58, vertexColors: true})
  shadeNail(layer)
  const sideControls: Record<string, DigitControlValues> = Object.fromEntries(
    sides.map(s => [s, controlsFor(digits, s, 'plates') ?? {}]),
  )
  const clay = look.clothing === false && look.shade && look.shade !== 'studio'
  const maps: Partial<ReturnType<typeof enamelMaps>> = clay ? {} : enamelMaps()
  for (const map of registration(body)) {
    const c = sideControls[map.side]
    if (!(enabled ?? !!c.toePlates)) continue
    const {geo, paint, shadow, conform} = plateShape(map, rest, c, geometry.attributes.shade)
    const enamel = new T.MeshPhysicalMaterial({name: 'Nail enamel', vertexColors: true, ...maps})
    shadeNail(enamel)
    const plate = new T.Mesh(geo, clay ? [mesh.material, mesh.material] : [enamel, layer])
    if (geo.userData.seated) group.userData.seated = true
    previewSurfaceMesh(plate)
    plate.name = map.side + ' ' + map.id + ' nail'
    plate.userData.toeJoint = map.id + '_02_' + (map.side === 'left' ? 'l' : 'r')
    plate.matrixAutoUpdate = false
    plate.castShadow = plate.receiveShadow = true
    group.add(plate)
    plates.push({plate, map, enamel, paint, shadow, conform, axes: [new V(), new V(), new V()]})
    if (features)
      for (const i of map.mask) {
        prior.push([i, features.getW(i)])
        features.setW(i, 0)
      }
  }
  if (features) features.needsUpdate = true
  mesh.add(group)
  function update(positions: ArrayLike<number>) {
    const minYBySide = {left: Infinity, right: Infinity}
    for (const {plate, map, axes, conform} of plates) {
      const m = frame(measure(map, positions, axes), plate.matrix).elements
      conform?.(positions, m)
      plate.matrixWorldNeedsUpdate = true
      const p = plate.geometry.attributes.position.array
      let min = minYBySide[map.side]
      for (let i = 0; i < p.length; i += 3) min = Math.min(min, p[i] * m[1] + p[i + 1] * m[5] + p[i + 2] * m[9] + m[13])
      minYBySide[map.side] = min
    }
    return {minYBySide, minY: Math.min(minYBySide.left, minYBySide.right)}
  }
  function dispose(): void {
    if (attachments.get(mesh) !== api) return
    group.removeFromParent()
    for (const {plate, enamel, shadow} of plates) {
      shadow(0)
      plate.geometry.dispose()
      enamel.dispose()
    }
    maps.normalMap?.dispose()
    maps.roughnessMap?.dispose()
    layer.dispose()
    if (features) {
      for (const [i, value] of prior) features.setW(i, value)
      features.needsUpdate = true
    }
    attachments.delete(mesh)
  }
  let finish: string | undefined
  function recolor(look: NailLook, pressure?: ArrayLike<number> | null): void {
    light(look, plates)
    const skin = look.skinSource === 'creator' && look.creatorSkin?.Skin
    const polish = skin
      ? [skin.ToenailTintColor, skin.ToenailTintIntensity, skin.ToenailMetallic, skin.ToenailRoughness]
      : [look.nailColor, look.nailTint]
    const {left, right} = look.footDetail ?? {}
    const key = JSON.stringify([
      polish,
      look.skin,
      ...[left, right].map(
        d =>
          d && [
            d.lightness,
            d.saturation,
            d.cuticleWarmth,
            d.nailOcclusion,
            ...toes.map(id => [d[id + 'Lightness'], d[id + 'Warmth']]),
          ],
      ),
    ])
    for (const plate of plates) {
      let load = plate.load ?? 0
      if (pressure !== undefined) {
        load = 0
        if (pressure) for (const i of plate.map.pad) load = Math.max(load, pressure[i] || 0)
        // Limit vertex uploads when the solver jitters at resting contact.
        load = Math.round(64 * sat(load)) / 64
      }
      if (key !== finish || plate.load !== load) plate.paint(look, plate.enamel, load)
      plate.load = load
    }
    finish = key
  }
  recolor(look)
  const api: ToePlates = {update, recolor, dispose, group, rest}
  attachments.set(mesh, api)
  update(rest)
  return api
}

export function recolorToePlates(mesh: T.Object3D, look: NailLook): void {
  attachments.get(mesh)?.recolor(look)
}

export function syncToePlates({body, mesh, m, look, geometry}: ToePlateSync): T.Group | undefined {
  const digits = (m.digits ?? {}) as DigitValues
  if (
    body.engine !== 'epic' ||
    !sides.some(s => digits[s]?.toePlates ?? digits.toePlates) ||
    (look.clothing !== false && (look.stockings! > 0 || look.fittedStockings || look.closedFootwear)) ||
    look.shade === 'wire'
  ) {
    disposeToePlates(mesh)
    return
  }
  const key = JSON.stringify([sides.map(s => controlsFor(digits, s, 'plates')), look.clothing, look.shade])
  let api = attachments.get(mesh)
  // A pose-only update may allocate a fresh rest buffer. Avoid rebuilding all
  // ten meshes when the actual local samples have stayed the same.
  if (
    !api ||
    api.key !== key ||
    (api.rest !== m.restPositions &&
      registration(body).some(({indices, padFaces}) => {
        const differs = (k: number) =>
          api!.rest[k] !== m.restPositions[k] ||
          api!.rest[k + 1] !== m.restPositions[k + 1] ||
          api!.rest[k + 2] !== m.restPositions[k + 2]
        return indices.some(differs) || padFaces?.some(i => differs(3 * i))
      }))
  ) {
    api = createToePlates({body, mesh, rest: m.restPositions, digits, look, geometry})
    api.key = key
  }
  api.recolor(look, m.footPressure ?? (m.dynamics?.pressure as ArrayLike<number> | undefined) ?? null)
  api.update(m.positions)
  return api.group
}
