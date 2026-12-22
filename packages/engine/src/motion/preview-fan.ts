import type {PreviewChannels} from '../types/motion.ts'
// Hybrid keys optionally carry one unsigned spread byte per xyzt station.
// The whole track must agree on the layout, including all-zero poses.
export function validFan(fan: unknown, width: number | undefined): fan is Uint8Array {
  return fan instanceof Uint8Array && fan.length > 0 && fan.length * 4 === width
}
export function validFans(
  samples: readonly ((Pick<PreviewChannels, 'fan'> & {motion?: ArrayLike<number>}) | null | undefined)[],
): boolean {
  if (samples[0]?.fan === undefined) return samples.every(s => s?.fan === undefined)
  const width = samples[0].motion?.length
  return samples.every(s => s?.motion?.length === width && validFan(s?.fan, width))
}
