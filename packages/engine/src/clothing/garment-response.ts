// Compliance grows linearly with tensile strain, so the effective
// stiffness falls as the band stretches.
export function bandStiffness(base: number, coefficient: number, stretch: number): number {
  const strain = Math.max(0, stretch - 1)
  return Math.max(1, base / (1 + coefficient * strain))
}

export {makePressureField} from '../dynamics/traction.ts'
