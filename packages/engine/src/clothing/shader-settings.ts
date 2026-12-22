// These are preview materials. Their controls have no effect on the mechanical
// fabric, its rest length, or its contacts.
import type {
  GarmentMaterialInput,
  NormalizedGarmentMaterial,
  ShaderBooleanField,
  ShaderColorField,
  ShaderControlGroup,
  ShaderField,
  ShaderId,
  ShaderNumberField,
  ShaderTextureField,
} from '../types/damage.ts'

const presets: Record<ShaderId, readonly [string, string, number, number]> = {
  hosiery: ['Sheer knit', '#241f2b', 0.78, 0.64],
  silk: ['Silk hosiery', '#4d414a', 0.7, 0.53],
  woven: ['Plain weave', '#787687', 1, 0.79],
  jersey: ['Jersey', '#534962', 1, 0.83],
  rib: ['Rib knit', '#24202c', 1, 0.69],
  satin: ['Satin', '#795165', 1, 0.4],
  denim: ['Denim', '#344962', 1, 0.87],
  velvet: ['Velvet', '#43223b', 1, 0.94],
  leather: ['Leather', '#4b332b', 1, 0.54],
  lace: ['Lace', '#342536', 0.93, 0.72],
  wool: ['Chunky wool', '#c5c6c7', 1, 0.94],
}
export const shaderOptions: [ShaderId, string][] = (
  Object.entries(presets) as [ShaderId, readonly [string, string, number, number]][]
).map(([key, [label]]) => [key, label])
const num = (
  key: string,
  label: string,
  value: number,
  max = 1,
  step = 0.001,
  min = 0,
  unit = '',
): ShaderNumberField => ({
  key,
  label,
  default: value,
  min,
  max,
  step,
  type: 'number',
  unit,
})
const color = (key: string, label: string, value: string): ShaderColorField => ({
  key,
  label,
  type: 'color',
  default: value,
})
const bool = (key: string, label: string, value: boolean): ShaderBooleanField => ({
  key,
  label,
  type: 'boolean',
  default: value,
})
const tex = (key: string, label: string): ShaderTextureField => ({key, label, type: 'texture', default: ''})
const group = (name: string, ...fields: ShaderField[]): ShaderControlGroup => ({group: name, fields})
const fibers = group(
  'Fiber highlights',
  num('specularStrength', 'Fiber sheen', 0.55, 2),
  color('primaryTint', 'Primary tint', '#fff5ed'),
  num('primarySmoothness', 'Primary smoothness', 0.445),
  num('primaryShift', 'Primary shift', 0.89, 1, 0.001, -1),
  bool('secondaryLobe', 'Secondary highlight', true),
  color('secondaryTint', 'Secondary tint', '#c9d2ed'),
  num('secondarySmoothness', 'Secondary smoothness', 0.967),
  num('secondaryShift', 'Secondary shift', -0.135, 1, 0.001, -1),
  bool('strandTangent', 'Across grain', true),
)
const rim = group(
  'Rim & transmission',
  color('rimColor', 'Rim tint', '#b6b1bb'),
  num('rimPower', 'Rim power', 2, 10, 0.01, 0.1),
  num('rimTransmission', 'Rim transmission', 0.35, 5),
  num('rimNoiseTiling', 'Noise repeats', 10, 80, 0.1, 0.1),
  tex('rimNoise', 'Rim noise'),
)
const pearl = group(
  'Pearl & glints',
  num('pearlStrength', 'Pearl strength', 0.387),
  num('pearlGrainScale', 'Grain scale', 572, 1800, 1, 1),
  num('pearlRandomness', 'Randomness', 0.435),
  num('pearlSpecularStrength', 'Specular strength', 0.64, 2),
  num('pearlEdgeStrength', 'Edge strength', 0.128, 2),
  num('pearlEdgeStart', 'Edge start', 0),
  num('pearlEdgeWidthPower', 'Edge power', 0.54, 5, 0.01, 0.01),
  num('pearlPullEdgeWidth', 'Pull edge width', 0.0122, 0.08, 0.0001, 0.0001, 'm'),
  num('pearlGlintStrength', 'Glint strength', 0.85, 3),
  num('pearlGlintDensity', 'Glint density', 0.117),
)
const coverage = group(
  'Matte coverage',
  num('frostBodyCoverage', 'Body coverage', 0.829),
  num('frostFootCoverage', 'Foot coverage', 0.889),
  num('frostClearAtStretch', 'Clear on stretch', 1),
  num('frostMatteSmoothness', 'Matte smoothness', 0.837),
  num('frostBoundaryStrength', 'Boundary strength', 1, 2),
  num('frostBoundaryWidth', 'Boundary width', 5.9, 20, 0.1, 0.1, 'px'),
  tex('footMask', 'Foot mask'),
)
const thinning = num('thinningStretch', 'Stretch for thinning', 25, 200, 1, 2, '%')
const knitCoverageControls = group(
  coverage.group,
  ...coverage.fields.map(f => (f.key === 'frostClearAtStretch' ? thinning : f)),
)
const detail = group(
  'Detail & emission',
  num('detailTiling', 'Detail repeats', 11, 80, 0.1, 0.1),
  tex('detailNormal', 'Detail normal'),
  num('detailNormalPower', 'Normal power', 0.2, 2),
  tex('detailOcclusion', 'Detail occlusion'),
  num('detailOcclusionPower', 'Occlusion power', 1),
  bool('twoSided', 'Both faces', true),
  num('emissionTiling', 'Emission repeats', 4, 80, 0.1, 0.1),
  color('emissionColor', 'Emission tint', '#fff1dd'),
  num('emissionPower', 'Emission power', 1, 5),
  tex('emissionMap', 'Emission'),
)
function sections(id: ShaderId): ShaderControlGroup[] {
  const [, tint, opacity, roughness] = presets[id]
  const knit = ['hosiery', 'silk', 'jersey', 'rib'].includes(id)
  const gloss = ['silk', 'satin', 'velvet'].includes(id)
  const body = group(
    'Surface',
    color('color', 'Dye', tint),
    num('opacity', 'Opacity', opacity),
    num('roughness', 'Roughness', roughness),
    num('metalness', 'Metalness', 0),
    num('rotation', 'Grain rotation', 0, 180, 1, -180, '°'),
  )
  const weave = group(
    'Weave',
    num('normalStrength', 'Normal strength', 1, 3),
    num('weaveTiling', 'Tile count', id === 'rib' ? 4 : 12, 80, 0.1, 0.1),
    num('weaveNormalStrength', 'Weave relief', 0.845, 3),
    num('weaveContrast', 'Weave contrast', id === 'wool' ? 0.88 : knit ? 0.025 : 0.09),
    tex('weaveNormalMap', 'Weave normal'),
  )
  const strain = group(
    'Stretch & folds',
    bool('tensionMode', 'Follow stretch', true),
    num('wrinkleStrength', 'Wrinkle strength', 9, 25, 0.1),
    num('tensionNormalBoost', 'Tension boost', 1.5, 5, 0.01),
    tex('baseWrinkleMap', 'Rest wrinkle normal'),
    tex('wrinkleMap', 'Fold normal'),
  )
  const maps = group(
    'Texture maps',
    num('mapScale', 'Repeats per meter', 4, 80, 0.1, 0.1),
    tex('colorMap', 'Base color'),
    tex('normalMap', 'Surface normal'),
    tex('roughnessMap', 'Roughness'),
    tex('opacityMap', 'Opacity'),
  )
  const result = [body, weave, strain]
  if (id === 'wool')
    result.push(
      group(
        'Wool yarn',
        num('woolRepeat', 'Rib spacing', 64, 180, 1, 10, 'mm'),
        num('woolCourse', 'Stitch height', 8, 24, 0.1, 1, 'mm'),
        num('woolFuzz', 'Fiber fuzz', 0.75, 2),
        num('woolHeather', 'Heather', 0.45, 1),
      ),
      group(
        'Yarn dye',
        bool('woolGradient', 'Gradient from hem', true),
        color('woolHemColor', 'Lower dye', '#606469'),
        num('woolFade', 'Fade length', 152, 1000, 1, 1, 'mm'),
        bool('woolStripe', 'Contrast stripe', false),
        color('woolStripeColor', 'Stripe dye', '#eae6e0'),
        num('woolStripeOffset', 'Stripe center', 24, 300, 0.5, 0, 'mm'),
        num('woolStripeWidth', 'Stripe width', 14, 100, 0.5, 1, 'mm'),
      ),
    )
  if (id === 'woven')
    result.push(
      group(
        'Hem trim',
        bool('stripedHem', 'Double stripe', false),
        color('stripeColor', 'Thread color', '#e5e1d8'),
        num('stripeOffset', 'Hem offset', 5, 80, 0.5, 0, 'mm'),
        num('stripeWidth', 'Stripe width', 8, 40, 0.5, 0.5, 'mm'),
        num('stripeGap', 'Gap', 4, 40, 0.5, 0, 'mm'),
      ),
    )
  if (id === 'hosiery') result.push(coverage, pearl)
  if (id === 'lace')
    result.push(
      group(
        'Openwork',
        num('laceScale', 'Repeats per meter', 45, 160, 0.5, 5),
        num('laceDensity', 'Lace density', 0.5),
      ),
    )
  if (id === 'silk') result.push(detail)
  if (gloss || id === 'hosiery') result.push(fibers, rim)
  return [...result, maps]
}
const schema = new Map<ShaderId, ShaderControlGroup[]>(shaderOptions.map(([id]) => [id, sections(id)]))
const fields = new Map<ShaderId, ShaderField[]>(
  Array.from(schema, ([id, groups]) => [id, groups.flatMap(g => g.fields)]),
)
const defaults = new Map<ShaderId, NormalizedGarmentMaterial>(
  Array.from(fields, ([id, list]) => [
    id,
    {shader: id, ...Object.fromEntries(list.map(f => [f.key, f.default]))} as NormalizedGarmentMaterial,
  ]),
)
const knitControls = schema.get('hosiery')!.map(g => (g === coverage ? knitCoverageControls : g))
const knitFields = [...fields.get('hosiery')!, thinning]
// Store both parameters on upgraded materials for undo. Show only the
// control that corresponds to the selected response.
export function materialFields(shader: string, knitVersion?: unknown): ShaderField[] {
  return shader === 'hosiery' && knitVersion === 2 ? knitFields : fields.get(shader as ShaderId)!
}
export function stockingFoldSlot(type?: string, region?: string, shader?: string): boolean {
  return type === 'stocking' && region !== 'band' && (shader === 'hosiery' || shader === 'silk')
}

export function materialControls(shader: string, knitVersion?: unknown): ShaderControlGroup[] {
  if (shader === 'hosiery' && knitVersion === 2) return knitControls
  return schema.get(shader as ShaderId) || schema.get('woven')!
}
export function shaderDefaults(shader: string): NormalizedGarmentMaterial {
  return {...(defaults.get(shader as ShaderId) || defaults.get('woven')!)}
}
function valid(field: ShaderField, value: unknown): boolean {
  switch (field.type) {
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    case 'number':
      return Number.isFinite(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'texture':
      return (
        typeof value === 'string' &&
        (value === '' ||
          (value.length <= 1500000 && /^data:image\/(?:png|webp|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(value)))
      )
  }
}
export function normalizeMaterial(
  input?: GarmentMaterialInput | null,
  fallback: string | GarmentMaterialInput = 'woven',
): NormalizedGarmentMaterial {
  const preset = typeof fallback === 'string' ? fallback : fallback?.shader
  const id: ShaderId = schema.has(input?.shader as ShaderId)
    ? (input!.shader as ShaderId)
    : schema.has(preset as ShaderId)
      ? (preset as ShaderId)
      : 'woven'
  const out = shaderDefaults(id)
  // The absence of a version identifies saved legacy materials, even when
  // a new garment supplies the appearance fallback for missing fields.
  if (input?.knitVersion !== undefined) {
    const {knitVersion} = input
    if (knitVersion !== 1 && knitVersion !== 2) throw new RangeError('Unsupported knit version')
    if (id === 'hosiery') {
      out.knitVersion = knitVersion
      if (knitVersion === 2) out.thinningStretch = thinning.default
    }
  }
  for (const field of materialFields(id, out.knitVersion)) {
    const {key, min, max} = field
    let value = input?.[key]
    if (!valid(field, value)) {
      if (id !== preset || !valid(field, (fallback as GarmentMaterialInput)?.[key])) continue
      value = (fallback as GarmentMaterialInput)[key]
    }
    out[key] = field.type === 'number' ? Math.max(min!, Math.min(max!, value as number)) : value
  }
  return out
}

// Relaxed yarn coverage before maps, opacity, damage and angle. Keep in
// sync with the fragment shader. The threshold in percent marks half the
// possible thinning on the leg. Reinforced foot yarn opens more slowly.
export function knitCoverage(
  coverage: number,
  foot: number,
  stretchPct: number,
  extension: number,
  compression: number,
  footCoverage = coverage,
): number {
  const ratio = (0.5 * extension) / (stretchPct * 0.01),
    t = Math.min(1, ratio)
  const shoulder = 0.12,
    u = Math.min(1, Math.min(t, 1 - t) / shoulder)
  const side = (shoulder * u * u * u * (1 - 0.5 * u)) / (1 - shoulder)
  const clear = t < shoulder ? side : t > 1 - shoulder ? 1 - side : (t - 0.5 * shoulder) / (1 - shoulder)
  const x = Math.max(0, Math.min(1, (coverage - 0.45) / 0.31))
  const dense = x * x * (3 - 2 * x)
  const leg = coverage * (1 - clear * (1 - dense) - 0.28 * t * t * (3 - 2 * t) * dense)
  const reinforced = footCoverage * 2 ** (-0.4 * ratio)
  return Math.min(1, (leg * (1 - foot) + reinforced * foot) * (1 + 0.3 * Math.min(1, compression / 0.22)))
}
