// The private surface archive stores four row-differenced RGB planes.
// Decode only the body normal and cavity planes. The other two belong
// to the neck on the face tile. No albedo or character data is needed.
export function packBodyDetail(bytes: Uint8Array, size: number): Uint8Array {
  const row = 3 * size,
    plane = row * size
  if (bytes.length !== 4 * plane) throw Error('Invalid body surface dimensions')
  for (const start of [0, plane]) {
    for (let i = start + row; i < start + plane; i++) bytes[i] += bytes[i - row]
  }
  const out = new Uint8Array(size * size * 4)
  for (let i = 0, j = 0; i < plane; i += 3, j += 4) {
    out[j] = bytes[i]
    out[j + 1] = 255 - bytes[i + 1] // DirectX to OpenGL tangent space
    out[j + 2] = bytes[i + 2]
    const k = plane + i
    out[j + 3] = Math.max(0, Math.round(0.42 * bytes[k] + 0.15 * bytes[k + 2] - 0.17 * bytes[k + 1]))
  }
  return out
}
