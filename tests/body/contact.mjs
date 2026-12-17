// Offline quality check. Build topology once, refit the AABBs after each pose,
// then look for edges crossing non-adjacent triangles in the resulting mesh.
function crosses(p, a, b, c, d, e) {
  const x = p[b] - p[a],
    y = p[b + 1] - p[a + 1],
    z = p[b + 2] - p[a + 2]
  const u = p[d] - p[c],
    v = p[d + 1] - p[c + 1],
    w = p[d + 2] - p[c + 2]
  const X = p[e] - p[c],
    Y = p[e + 1] - p[c + 1],
    Z = p[e + 2] - p[c + 2]
  const px = y * Z - z * Y,
    py = z * X - x * Z,
    pz = x * Y - y * X
  const det = u * px + v * py + w * pz
  if (Math.abs(det) < 1e-14) return false
  const tx = p[a] - p[c],
    ty = p[a + 1] - p[c + 1],
    tz = p[a + 2] - p[c + 2]
  const s = (tx * px + ty * py + tz * pz) / det
  if (s < 0 || s > 1) return false
  const qx = ty * w - tz * v,
    qy = tz * u - tx * w,
    qz = tx * v - ty * u
  const t = (x * qx + y * qy + z * qz) / det
  if (t < 0 || t + s > 1) return false
  const f = (X * qx + Y * qy + Z * qz) / det
  return f > 0 && f < 1
}

export function contactDetector(model) {
  const { baseIndex, anchor, indices } = model
  const F = indices.length / 3
  const idx = Uint32Array.from(indices, (i) => 3 * i)
  const welded = Uint32Array.from(indices, (i) => baseIndex[i])
  const neighbors = (a, b) => {
    for (let i = a; i < a + 3; i++) for (let j = b; j < b + 3; j++) if (welded[i] === welded[j]) return true
    return false
  }
  const intersects = (p, a, b) => {
    const A = idx[a],
      B = idx[a + 1],
      C = idx[a + 2],
      D = idx[b],
      E = idx[b + 1],
      G = idx[b + 2]
    return (
      crosses(p, A, B, D, E, G) ||
      crosses(p, B, C, D, E, G) ||
      crosses(p, C, A, D, E, G) ||
      crosses(p, D, E, A, B, C) ||
      crosses(p, E, G, A, B, C) ||
      crosses(p, G, D, A, B, C)
    )
  }
  const leaves = Uint32Array.from({ length: F }, (_, i) => i)
  const center = new Float32Array(F * 3)
  const boxes = new Float32Array(F * 12),
    child1 = new Int32Array(F * 2),
    child2 = new Int32Array(F * 2)
  for (let i = 0; i < F; i++)
    for (let k = 0; k < 3; k++) {
      center[3 * i + k] =
        (anchor[idx[i * 3] + k] + anchor[idx[i * 3 + 1] + k] + anchor[idx[i * 3 + 2] + k]) / 3
    }
  let next = F
  function build(start, end) {
    if (end - start === 1) return leaves[start]
    let largest = -1,
      axis = 0
    for (let k = 0; k < 3; k++) {
      let min = Infinity,
        max = -Infinity
      for (let i = start; i < end; i++) {
        const c = center[3 * leaves[i] + k]
        if (c < min) min = c
        if (c > max) max = c
      }
      if (max - min > largest) {
        largest = max - min
        axis = k
      }
    }
    leaves.subarray(start, end).sort((a, b) => center[a * 3 + axis] - center[b * 3 + axis])
    const mid = (start + end) >> 1
    const a = build(start, mid),
      b = build(mid, end)
    child1[next] = a
    child2[next] = b
    return next++
  }
  const root = build(0, F)
  function refit(p) {
    for (let i = 0; i < F; i++) {
      const a = idx[i * 3],
        b = idx[i * 3 + 1],
        c = idx[i * 3 + 2]
      for (let k = 0; k < 3; k++) {
        boxes[i * 6 + k] = Math.min(p[a + k], p[b + k], p[c + k])
        boxes[i * 6 + 3 + k] = Math.max(p[a + k], p[b + k], p[c + k])
      }
    }
    for (let i = F; i <= root; i++) {
      const a = child1[i] * 6,
        b = child2[i] * 6
      for (let k = 0; k < 3; k++) {
        boxes[i * 6 + k] = Math.min(boxes[a + k], boxes[b + k])
        boxes[i * 6 + 3 + k] = Math.max(boxes[a + 3 + k], boxes[b + 3 + k])
      }
    }
  }
  function check(p, i, j, out) {
    if (i === j) {
      if (i < F) return
      check(p, child1[i], child1[i], out)
      check(p, child1[i], child2[i], out)
      check(p, child2[i], child2[i], out)
      return
    }
    const a = i * 6,
      b = j * 6
    if (
      boxes[a] > boxes[b + 3] ||
      boxes[a + 1] > boxes[b + 4] ||
      boxes[a + 2] > boxes[b + 5] ||
      boxes[b] > boxes[a + 3] ||
      boxes[b + 1] > boxes[a + 4] ||
      boxes[b + 2] > boxes[a + 5]
    )
      return
    if (i < F && j < F) {
      if (!neighbors(i * 3, j * 3) && intersects(p, i * 3, j * 3)) out.push([i, j])
    } else if (i >= F && j >= F) {
      check(p, child1[i], child1[j], out)
      check(p, child1[i], child2[j], out)
      check(p, child2[i], child1[j], out)
      check(p, child2[i], child2[j], out)
    } else if (i >= F) {
      check(p, child1[i], j, out)
      check(p, child2[i], j, out)
    } else {
      check(p, i, child1[j], out)
      check(p, i, child2[j], out)
    }
  }
  return (p) => {
    const out = []
    refit(p)
    check(p, root, root, out)
    return out
  }
}
