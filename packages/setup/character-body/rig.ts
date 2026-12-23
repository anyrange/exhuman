// Construct world transforms and the sparse vertex deformation basis in
// double precision, rounding once at the archive boundary. Use arithmetic
// for trig so the final bytes don't depend on the runtime's libm version.
// Half angles in this pinned model are in [-π/2, π/2]. At that bound
// 20 Taylor terms with 120 fractional bits suffice for binary64 results.
import type {WeightGroup} from './dna.ts'

type Numbers = ArrayLike<number> & Iterable<number>

/** What the rig needs of the decoded body DNA. */
export interface RigInput {
  parents: ArrayLike<number>
  translation: Numbers
  rotation: ArrayLike<number>
  globalBasis: ArrayLike<number>
  groups: WeightGroup[]
  rawNames: string[]
  shapes: {channel: number; vertices: Numbers; delta: ArrayLike<number>}[]
  targetIds: Map<number, number>
  skin: {jointIds: ArrayLike<number>; weights: ArrayLike<number>; offsets: ArrayLike<number>}
  vertexCount: number
}

const scale = 1n << 120n
function sincos(degrees: number): [number, number] {
  const x = BigInt(degrees * (Math.PI / 180) * Number(scale))
  const square = (-x * x) / scale
  let s = x,
    c = scale,
    ds = x,
    dc = scale
  for (let i = 2n; i <= 40n; i += 2n) {
    ds = (ds * square) / (scale * i * (i + 1n))
    dc = (dc * square) / (scale * i * (i - 1n))
    s += ds
    c += dc
  }
  return [Number(s) / Number(scale), Number(c) / Number(scale)]
}

// Emulate the original fused multiply-add without intermediate rounding.
// These components are products of two fixed-point trigonometric values.
// Even a one-ulp change here can affect thousands of skin coefficients.
function fma(a: number, b: number, c: number) {
  const unit = 1n << 240n,
    f = (x: number) => BigInt(x * Number(unit))
  return Number(f(a) * f(b) + f(c) * unit) / Number(unit * unit)
}

function rotation(euler: ArrayLike<number>, offset: number) {
  const [sx, cx] = sincos(euler[offset] / 2),
    [sy, cy] = sincos(euler[offset + 1] / 2),
    [sz, cz] = sincos(euler[offset + 2] / 2)
  const x = cz * (cy * sx) - sz * (sy * cx),
    y = cz * (sy * cx) + sz * (cy * sx)
  const z = fma(-cz, sy * sx, sz * (cy * cx)),
    w = fma(sz, sy * sx, cz * (cy * cx))
  return [
    x * x - y * y - z * z + w * w,
    2 * (x * y - w * z),
    2 * (x * z + w * y),
    2 * (x * y + w * z),
    -x * x + y * y - z * z + w * w,
    2 * (y * z - w * x),
    2 * (x * z - w * y),
    2 * (y * z + w * x),
    -x * x - y * y + z * z + w * w,
  ]
}

// Select the dominant component to avoid singularities near a half turn.
function orientation(m: number[]) {
  const trace = m[0] + m[4] + m[8]
  const q: number[] = []
  if (trace >= Math.max(m[0], m[4], m[8])) {
    q.push(m[7] - m[5], m[2] - m[6], m[3] - m[1], 1 + trace)
  } else {
    const i = m[0] >= m[4] && m[0] >= m[8] ? 0 : m[4] >= m[8] ? 1 : 2
    const j = (i + 1) % 3,
      k = (i + 2) % 3
    q[i] = 1 + 2 * m[4 * i] - trace
    q[j] = m[i * 3 + j] + m[j * 3 + i]
    q[k] = m[i * 3 + k] + m[k * 3 + i]
    q[3] = m[k * 3 + j] - m[j * 3 + k]
  }
  const length = Math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2 + q[3] ** 2)
  return q.map(x => x / length)
}

// Apply a 3×3 rotation on the left to three rows in a larger matrix.
function compose(m: number[], fields: number[] | Float64Array, start: number, width: number, parent?: number) {
  for (let i = start; i < start + width; i++) {
    const x = fields[i],
      y = fields[i + width],
      z = fields[i + 2 * width]
    for (let k = 0; k < 3; k++) {
      const v = i + k * width
      const translation = parent === undefined ? 0 : fields[parent + v - start]
      fields[v] = translation + (m[3 * k] * x + m[3 * k + 1] * y + m[3 * k + 2] * z)
    }
  }
}

function skeleton({parents, translation, rotation: angles, groups, rawNames, shapes}: RigInput) {
  const count = parents.length,
    width = rawNames.length - shapes.length
  const positions = Float64Array.from(translation),
    axes: number[][] = [],
    jointRotation = new Float32Array(count * 4)
  const basis = new Float64Array(count * 3 * width)
  for (const {cols, rows, values} of groups) {
    for (let i = 0; i < rows.length; i++) {
      const joint = Math.floor(rows[i] / 9),
        axis = rows[i] % 9
      if (axis > 2) continue
      for (let j = 0; j < cols.length; j++) {
        const col = cols[j] - shapes.length
        if (col >= 0 && col < width) basis[(3 * joint + axis) * width + col] += values[i * cols.length + j]
      }
    }
  }
  for (let i = 0; i < count; i++) {
    const parent = parents[i],
      m = rotation(angles, i * 3)
    if (parent >= 0) {
      compose(axes[parent], positions, i * 3, 1, parent * 3)
      compose(axes[parent], basis, i * 3 * width, width, parent * 3 * width)
      compose(axes[parent], m, 0, 3)
    }
    axes.push(m)
    jointRotation.set(orientation(m), 4 * i)
  }
  return {jointBase: Float32Array.from(positions), jointRotation, basis, width}
}

function deformations({shapes, targetIds, skin, vertexCount}: RigInput, matrix: Float64Array, width: number) {
  // First count all nonzero contributions for each vertex. Morph channels
  // precede the weighted translation channels, so no global sort is needed.
  const counts = new Uint32Array(vertexCount),
    row = new Float64Array(3 * width)
  const {jointIds, weights, offsets} = skin
  for (const shape of shapes) for (const vertex of shape.vertices) counts[vertex]++
  function visit(insert: (v: number, col: number, x: number, y: number, z: number) => void) {
    for (let v = 0; v < vertexCount; v++) {
      row.fill(0)
      for (let j = offsets[v]; j < offsets[v + 1]; j++) {
        const start = jointIds[j] * row.length
        for (let k = 0; k < row.length; k++) row[k] += weights[j] * matrix[start + k]
      }
      for (let col = 0; col < width; col++) {
        const x = row[col],
          y = row[col + width],
          z = row[col + 2 * width]
        if (x || y || z) insert(v, shapes.length + col, x, y, z)
      }
    }
  }
  visit(v => counts[v]++)
  const basisOffsets = new Uint32Array(vertexCount + 1)
  for (let v = 0; v < vertexCount; v++) basisOffsets[v + 1] = basisOffsets[v] + counts[v]
  const n = basisOffsets[vertexCount],
    basisIds = new Uint16Array(n),
    basis = new Float32Array(3 * n)
  const next = basisOffsets.slice()
  function insert(v: number, col: number, x: number, y: number, z: number) {
    const p = next[v]++
    basisIds[p] = col
    basis[3 * p] = x
    basis[3 * p + 1] = y
    basis[3 * p + 2] = z
  }
  for (const {channel, vertices, delta} of shapes) {
    const col = targetIds.get(channel)!
    for (let i = 0; i < vertices.length; i++) insert(vertices[i], col, delta[3 * i], delta[3 * i + 1], delta[3 * i + 2])
  }
  visit(insert)
  return {basisOffsets, basisIds, basis}
}

export function rig<Dna extends RigInput>(dna: Dna) {
  const {jointBase, jointRotation, basis, width} = skeleton(dna)
  const {parents, globalBasis, skin} = dna
  return {
    globalBasis: globalBasis as Dna['globalBasis'],
    parents: parents as Dna['parents'],
    jointBase,
    jointRotation,
    jointBasis: Float32Array.from(basis),
    ...(skin as Dna['skin']),
    ...deformations(dna, basis, width),
  }
}
