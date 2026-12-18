import {smooth} from '../sand-finish.ts'

// In neck-to-waist pattern millimetres, sample the shoulder blades and the
// base of the neck. The standard cut covers a 96 mm back and a 70 mm neck
// half-width. Blend in extra room only where the wearer exceeds the draft.
export function yokeEase(positions: ArrayLike<number>, waist: number, mm: number) {
  let back = 0,
    neck = 0
  for (let i = 0; i < positions.length; i += 3) {
    const x = Math.abs(positions[i]) / mm
    if (x > 125) continue
    const y = (positions[i + 1] - waist) / mm
    if (Math.abs(y - 240) < 10) back = Math.max(back, -positions[i + 2] / mm)
    if (Math.abs(y - 365) < 10) neck = Math.max(neck, x)
  }
  return {back: smooth((back - 96) / 14), neck: smooth((neck - 70) / 20)}
}
