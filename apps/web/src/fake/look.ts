import {
  FeatureUnavailable,
  InvalidInput,
  type CommandInputDecoded,
  type CommandOutput,
  type EyeParams,
  type MakeupLayers,
  type SkinControl,
} from '@exhuman/contracts'
import {foundationColor, toLinear} from '~/components/look/foundation'
import type {Ctx} from './document'
import {findControl} from './face'

type Mutable<T> = {-readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K]}

export interface FakeLook {
  skin: string
  skinLibrary: string
  skinControls: Record<string, number>
  eyeSource: EyeParams['source']
  eyeFields: Record<string, number | string>
  rightEye: Record<string, number | string>
  creatorEyes: number | null
  creatorMakeup: Mutable<MakeupLayers>
  makeupBase: string | null
}

export const TONES = [
  '#f4dccb',
  '#ecc9b0',
  '#e2b799',
  '#d8a685',
  '#cc9572',
  '#bd8461',
  '#ac7352',
  '#9a6346',
  '#88543b',
  '#764731',
  '#653b29',
  '#553122',
  '#46281d',
  '#392118',
  '#2d1a14',
  '#221410',
]

const LIBRARIES = {procedural: 'Procedural', 'sample-a': 'Sample A', 'sample-b': 'Sample B'}
const EYE_PRESETS = 12

type SkinDef = Omit<SkinControl, 'value' | 'default'> & {readonly initial: number}
const s = (
  key: string,
  label: string,
  initial: number,
  [min, max, step, unit]: readonly [number, number, number, string] = [0, 100, 1, '%'],
): SkinDef => ({key, label, initial, min, max, step, unit})

const SKIN: Readonly<Record<string, ReadonlyArray<SkinDef>>> = {
  'Sample detail': [
    s('skinSampleWidth', 'Sample width', 100, [40, 200, 1, 'mm']),
    s('skinSampleBlend', 'Sample blend', 60),
  ],
  Pigment: [
    s('skinMelanin', 'Melanin', 0, [-100, 100, 1, '%']),
    s('skinWarmth', 'Warmth', 0, [-100, 100, 1, '%']),
    s('skinOlive', 'Olive', 0, [-100, 100, 1, '%']),
    s('skinLayer', 'Pigment layer', 80, [35, 160, 1, 'µm']),
    s('skinSaturation', 'Saturation', 100, [0, 160, 1, '%']),
  ],
  'Blood and color': [
    s('skinBlood', 'Blood volume', 35),
    s('skinFlush', 'Cheeks and nose', 30),
    s('skinUnderEye', 'Under eyes', 25),
    s('skinMottle', 'Mottling', 35),
  ],
  Scattering: [
    s('skinScatter', 'Scattering', 75),
    s('skinRadius', 'Diffusion scale', 1, [0, 5, 0.05, '×']),
    s('skinDepth', 'Penetration', 4, [0.5, 10, 0.1, 'mm']),
    s('skinTransmission', 'Backlight', 50),
  ],
  'Oil and highlights': [
    s('skinRoughness', 'Roughness', 50),
    s('skinIndex', 'Refractive index', 1.42, [1.25, 1.65, 0.01, '']),
    s('skinOil', 'Oiliness', 28),
    s('skinSheen', 'Cheek sheen', 0, [-100, 100, 1, '%']),
    s('skinSweat', 'Sweat', 0),
  ],
  'Pores and fine lines': [
    s('skinPores', 'Pore depth', 65),
    s('skinPoreSize', 'Pore size', 100, [45, 220, 1, '%']),
    s('skinLines', 'Fine lines', 15),
    s('skinDry', 'Dryness', 14),
  ],
  'Freckles and spots': [
    s('skinFreckles', 'Freckle density', 8),
    s('skinFreckleSize', 'Freckle size', 100, [40, 240, 1, '%']),
    s('skinSpots', 'Larger spots', 4),
    s('skinPattern', 'Pattern', 0, [0, 99, 1, '']),
  ],
}
const SKIN_DEFS = Object.values(SKIN).flat()

const FINISH_GROUPS = ['Blood and color', 'Oil and highlights', 'Pores and fine lines']
const FINISHES: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  Natural: {},
  Matte: {skinOil: 10, skinRoughness: 70},
  Dewy: {skinOil: 55, skinRoughness: 35},
  Flushed: {skinFlush: 70, skinSweat: 40},
}

type EyeDef = {
  readonly key: string
  readonly label: string
  readonly max: number
  readonly initial: number | string
}
const e = (key: string, label: string, initial: number | string, max = 100): EyeDef => ({
  key,
  label,
  initial,
  max,
})
const EYES: ReadonlyArray<EyeDef> = [
  e('eyeColor', 'Iris color', '#6b4a2c'),
  e('eyeIris', 'Iris size', 50),
  e('eyePupil', 'Pupil size', 40),
  e('eyeRing', 'Iris ring', 55),
  e('eyeVeins', 'Veins', 40),
  e('eyeWetness', 'Wetness', 60),
  e('eyeInnerColor', 'Inner color', '#b98445'),
  e('eyeInnerMix', 'Inner color amount', 0),
  e('eyeFibres', 'Fibres', 50),
  e('eyeRotation', 'Iris rotation', 0, 360),
  e('eyeSeed', 'Pattern seed', 0, 99999),
]

const MAKEUP_TYPES = {
  Eyes: ['None', 'ThinLine', 'SoftShade', 'WingedLine'],
  Blush: ['None', 'Angled', 'Round'],
  Lips: ['None', 'Natural', 'Defined'],
}

export const initialLook = (): FakeLook => ({
  skin: '#d9a98c',
  skinLibrary: 'procedural',
  skinControls: Object.fromEntries(SKIN_DEFS.map(def => [def.key, def.initial])),
  eyeSource: null,
  eyeFields: Object.fromEntries(EYES.map(def => [def.key, def.initial])),
  rightEye: {},
  creatorEyes: null,
  creatorMakeup: {
    Foundation: {
      bApplyFoundation: false,
      PresetIndex: 0,
      Color: '#000000',
      Intensity: 0.5,
      Roughness: 0.65,
      Concealer: 0.5,
    },
    Eyes: {
      Type: 'None',
      Edge: 0.5,
      SecondaryStrength: 1,
      PrimaryColor: '#4d2212',
      SecondaryColor: '#000000',
      Roughness: 0.75,
      Opacity: 0.85,
      Metalness: 0,
    },
    Blush: {Type: 'None', Color: '#8a2430', Intensity: 0.4, Roughness: 0.6},
    Lips: {Type: 'None', Color: '#86201d', Roughness: 0.25, Opacity: 0.7, Metalness: 0.2},
  },
  makeupBase: null,
})

export const LOOK_CATALOG = {
  eyes: Array.from({length: EYE_PRESETS}, (_, index) => ({
    id: index + 1,
    label: `Preset ${index + 1}`,
    name: `Preset ${index + 1}`,
    color: '#6b5a4a',
    centre: null,
    primary: '#6b5a4a',
    secondary: '#6b5a4a',
  })),
  skins: Object.entries(LIBRARIES).map(([id, name]) => ({id, name})),
  tones: TONES.map((color, id) => ({id, color})),
  finishes: Object.keys(FINISHES).map(id => ({id})),
}

const makeupLayers = ({creatorMakeup, makeupBase, skin}: FakeLook): Mutable<MakeupLayers> => {
  const {Foundation} = creatorMakeup
  return {
    ...creatorMakeup,
    Foundation: {
      ...Foundation,
      Color:
        makeupBase === skin || Foundation.PresetIndex < 0
          ? Foundation.Color
          : foundationColor(skin, Foundation.PresetIndex),
    },
  }
}

const finishOf = (look: FakeLook) =>
  Object.entries(FINISHES).find(([, finish]) =>
    FINISH_GROUPS.flatMap(group => SKIN[group] ?? []).every(
      def => (look.skinControls[def.key] ?? def.initial) === (finish[def.key] ?? def.initial),
    ),
  )?.[0] ?? null

const eyePresetOf = (look: FakeLook) => {
  const index = look.eyeSource === 'creator' ? look.creatorEyes : null
  return {left: index, right: index}
}

const lookParams = ({state: {look}}: Ctx, input: CommandInputDecoded<'look.params'>): CommandOutput<'look.params'> => {
  const wants = (section: string) => input.section === 'all' || input.section === section
  return {
    ...(wants('skin')
      ? {
          skin: {
            tone: look.skin,
            tones: TONES,
            finishes: Object.keys(FINISHES),
            finish: finishOf(look),
            library: look.skinLibrary,
            libraries: LIBRARIES,
            groups: Object.entries(SKIN).map(([name, defs]) => ({
              name,
              controls: defs.map(({initial, ...def}) => ({
                ...def,
                default: initial,
                value: look.skinControls[def.key] ?? initial,
              })),
            })),
          },
        }
      : {}),
    ...(wants('eyes')
      ? {
          eyes: {
            source: look.eyeSource,
            presets: EYE_PRESETS,
            preset: eyePresetOf(look),
            sides: {left: look.eyeFields, right: {...look.eyeFields, ...look.rightEye}},
            fields: EYES.map(({key, label, max, initial}) => {
              const value = look.eyeFields[key] ?? initial
              return typeof value === 'string'
                ? {key, label, type: 'color', min: 0, max, default: String(initial), value}
                : {key, label, type: 'range', min: 0, max, default: Number(initial), value}
            }),
          },
        }
      : {}),
    ...(wants('makeup') ? {makeup: {types: MAKEUP_TYPES, layers: makeupLayers(look)}} : {}),
  }
}

const skinSet = ({state: {look}}: Ctx, input: CommandInputDecoded<'skin.set'>): CommandOutput<'skin.set'> => {
  const bad = (reason: string) => new InvalidInput({reason, command: 'skin.set'})
  const finish = input.finish === undefined ? undefined : FINISHES[input.finish]
  if (input.finish !== undefined && finish === undefined) {
    throw bad(`Unknown finish "${input.finish}". Valid: ${Object.keys(FINISHES).join(', ')}`)
  }
  if (input.library !== undefined && !(input.library in LIBRARIES)) {
    throw bad(`Unknown skin library "${input.library}". Valid: ${Object.keys(LIBRARIES).join(', ')}`)
  }
  if (input.library === 'sample-b') {
    throw new FeatureUnavailable({
      feature: 'skin library sample-b',
      reason: 'This surface needs an optional package that is not installed.',
    })
  }
  const entries = Object.entries(input.values ?? {}).map(
    ([key, value]) => [findControl(SKIN_DEFS, key, 'skin.set', 'skin control'), value] as const,
  )
  for (const [control, value] of entries) {
    if (value < control.min || value > control.max) {
      throw bad(`${control.label} must be within ${control.min}–${control.max}.`)
    }
  }
  if (input.tone !== undefined) {
    look.skin = typeof input.tone === 'string' ? input.tone : (TONES[input.tone] ?? look.skin)
  }
  if (finish !== undefined) {
    for (const def of FINISH_GROUPS.flatMap(group => SKIN[group] ?? [])) {
      look.skinControls[def.key] = finish[def.key] ?? def.initial
    }
  }
  if (input.library !== undefined) look.skinLibrary = input.library
  for (const [control, value] of entries) look.skinControls[control.key] = value
  return {
    skin: {
      tone: look.skin,
      library: look.skinLibrary,
      ...Object.fromEntries(entries.map(([control, value]) => [control.key, value])),
    },
  }
}

const eyesSet = ({state: {look}}: Ctx, input: CommandInputDecoded<'eyes.set'>): CommandOutput<'eyes.set'> => {
  for (const [key, value] of Object.entries(input.values)) {
    const field = EYES.find(def => def.key === key)
    if (field === undefined) {
      throw new InvalidInput({reason: `Unknown eye field "${key}".`, command: 'eyes.set'})
    }
    if (typeof value === 'number' && (value < 0 || value > field.max)) {
      throw new InvalidInput({
        reason: `${field.label} must be within 0–${field.max}.`,
        command: 'eyes.set',
      })
    }
  }
  look.eyeSource = 'studio'
  if (input.side === 'right') Object.assign(look.rightEye, input.values)
  else {
    // An edit to one eye leaves the other as it was.
    if (input.side === 'left') look.rightEye = {...look.eyeFields, ...look.rightEye}
    else for (const key of Object.keys(input.values)) delete look.rightEye[key]
    Object.assign(look.eyeFields, input.values)
  }
  return {eyes: {...input.values}}
}

const eyesPreset = ({state: {look}}: Ctx, input: CommandInputDecoded<'eyes.preset'>): CommandOutput<'eyes.preset'> => {
  if (input.index > EYE_PRESETS) {
    throw new InvalidInput({
      reason: `Eye preset index must be 1–${EYE_PRESETS}.`,
      command: 'eyes.preset',
    })
  }
  look.eyeSource = 'creator'
  look.creatorEyes = input.index
  return {index: input.index, name: null}
}

const makeupSet = ({state: {look}}: Ctx, input: CommandInputDecoded<'makeup.set'>): CommandOutput<'makeup.set'> => {
  const layers = makeupLayers(look)
  const layer: Record<string, number | string | boolean> = layers[input.layer]
  for (const [key, value] of Object.entries(input.values)) {
    const current = layer[key]
    if (current === undefined) {
      throw new InvalidInput({
        reason: `Unknown ${input.layer} field "${key}". Valid: ${Object.keys(layer).join(', ')}`,
        command: 'makeup.set',
      })
    }
    const types = input.layer === 'Foundation' ? [] : MAKEUP_TYPES[input.layer]
    const [min, max] = key === 'PresetIndex' ? [-1, 34] : [0, 1]
    if (
      typeof value !== typeof current ||
      (key === 'Type' && !types.includes(String(value))) ||
      (typeof value === 'number' && (value < min || value > max))
    ) {
      throw new InvalidInput({
        reason: `Invalid makeup setting · ${input.layer} ${key}`,
        command: 'makeup.set',
      })
    }
  }
  Object.assign(layer, input.values)
  if (input.layer === 'Foundation' && input.values.PresetIndex !== undefined) {
    const {Foundation} = layers
    Foundation.Color = Foundation.PresetIndex < 0 ? look.skin : foundationColor(look.skin, Foundation.PresetIndex)
  }
  look.creatorMakeup = layers
  look.makeupBase = look.skin
  return {
    makeup: Object.fromEntries(
      Object.entries(layer).map(([key, value]) => [
        key,
        typeof value === 'string' && value.startsWith('#') ? [...toLinear(value), 1] : value,
      ]),
    ),
  }
}

export const lookHandlers = {
  'look.params': lookParams,
  'skin.set': skinSet,
  'eyes.set': eyesSet,
  'eyes.preset': eyesPreset,
  'makeup.set': makeupSet,
}
