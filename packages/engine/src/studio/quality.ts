// Embed profiles in the project so the same shot travels between computers.
import epicTables from '../epic/tables.ts'
import type {
  QualityInput,
  QualityOptics,
  QualityProfile,
  QualitySection,
  QualitySet,
  QualitySource,
} from '../types/studio.ts'
const source = epicTables['studio/quality-presets.json'] as QualitySource
export const profileNames = Object.keys(source.presets)
export const qualitySource = source
export const postLimits: Record<string, number[]> = {
  AutoExposureBias: [-15, 15],
  BloomIntensity: [0, 8],
  LensFlareIntensity: [0, 16],
  VignetteIntensity: [0, 1],
  BlueCorrection: [0, 1],
  ExpandGamut: [0, 1],
  ToneCurveAmount: [0, 1],
  MotionBlurAmount: [0, 1],
  MotionBlurMax: [0, 100],
  PathTracingMaxBounces: [1, 128],
}
export const defaultOptics: QualityOptics = {fstop: 0, focus: 0}
export const opticalLimits: Record<string, number[]> = {fstop: [0, 32], focus: [0, 10000]}
const clamp = (v: number, [a, b]: number[]) => Math.max(a, Math.min(v, b))
function factory(id: number): QualityProfile {
  const name = profileNames[id]
  return {
    name: name ?? 'NewProfile',
    flags: {...source.presets[name ?? 'Medium']},
    post: {...source.post},
    optics: {...defaultOptics},
  }
}
export function qualitySet(name = 'Epic'): QualitySet {
  return {selected: Math.max(0, profileNames.indexOf(name)), profiles: profileNames.map((_, i) => factory(i))}
}
export const isBuiltIn = (i: number) => i >= 0 && i < profileNames.length
export const currentQuality = (q: QualitySet | null | undefined): QualityProfile | null =>
  q?.studio ? null : (q?.profiles?.[q.selected] ?? null)
export function qualityName(name: string, profiles: QualityProfile[]): string {
  let result = name,
    suffix = 1
  while (profiles.some(p => p.name === result)) result = name + '_' + suffix++
  return result
}
export function changeProfile(q: QualitySet, type: string, value?: unknown): QualityProfile | null {
  const {profiles, selected} = q
  const p = profiles[selected]
  switch (type) {
    case 'select':
      if (!Number.isInteger(value) || !profiles[value as number]) throw Error('Unknown rendering profile')
      q.selected = value as number
      break
    case 'reset':
      if (!isBuiltIn(selected)) throw Error('Choose a built-in profile to reset.')
      profiles[selected] = factory(selected)
      break
    case 'remove':
      if (isBuiltIn(selected)) throw Error('Built-in profiles cannot be removed.')
      profiles.splice(selected, 1)
      q.selected = 0
      break
    case 'clone':
    case 'add': {
      const item = type === 'clone' ? structuredClone(p) : factory(-1)
      item.name = qualityName(type === 'clone' ? p.name + '_Clone' : item.name, profiles)
      profiles.push(item)
      q.selected = profiles.length - 1
      break
    }
    case 'rename': {
      if (isBuiltIn(selected)) throw Error('Built-in profile names are reserved.')
      const name = typeof value === 'string' ? value.trim() : ''
      if (!name || name.length > 120) throw Error('Enter a profile name of 1 to 120 characters.')
      if (profileNames.includes(name)) throw Error('Epic, High and Medium are reserved profile names.')
      p.name = name
      break
    }
    default:
      throw Error('Unknown profile operation')
  }
  return currentQuality(q)
}
export function verifiedQuality(q: QualityInput): QualitySet {
  if (!q || !Array.isArray(q.profiles) || q.profiles.length < 3) throw Error('Invalid rendering profile list')
  const result = qualitySet()
  for (let i = 0; i < q.profiles.length; i++) {
    const row = q.profiles[i],
      dst = factory(i)
    if (!row || typeof row !== 'object' || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 2048)
      throw Error('Invalid profile name')
    if (!isBuiltIn(i) && !profileNames.includes(row.name)) dst.name = row.name
    for (const [set, limits] of [
      ['flags', {PreviewScreenPercentage: [1, 400]}],
      ['post', postLimits],
      ['optics', opticalLimits],
    ] as ['flags' | 'post' | 'optics', Record<string, number[]>][]) {
      for (const [key, base] of Object.entries(dst[set])) {
        const raw = row[set]?.[key]
        if (raw === undefined) continue
        if (typeof raw !== typeof base || (typeof raw === 'number' && !Number.isFinite(raw)))
          throw Error('Invalid rendering option ' + key)
        if (limits[key]) {
          const safe = clamp(raw as number, limits[key])
          ;(dst[set] as QualitySection)[key] = ['PreviewScreenPercentage', 'PathTracingMaxBounces'].includes(key)
            ? Math.round(safe)
            : safe
        } else if (typeof base === 'boolean') (dst[set] as QualitySection)[key] = raw as boolean
      }
    }
    result.profiles[i] = dst
  }
  if (Number.isInteger(q.selected) && result.profiles[q.selected as number]) result.selected = q.selected as number
  if (q.studio === true) result.studio = true
  return result
}
export function renderDimensions(
  w: number,
  h: number,
  p: QualityProfile | null | undefined,
  max: number,
  still = false,
): [number, number] {
  const requested = !still && p?.flags.bPreviewingScreenPercentage ? p.flags.PreviewScreenPercentage! / 100 : 1
  // Cap framebuffer memory when exporting oversized stills or supersampling.
  const factor = Math.min(requested, max / Math.max(1, w, h), Math.sqrt(((still ? 24 : 10) * 1e6) / Math.max(1, w * h)))
  return [Math.max(1, Math.round(w * factor)), Math.max(1, Math.round(h * factor))]
}
