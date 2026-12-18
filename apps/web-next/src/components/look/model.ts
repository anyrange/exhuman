import type {LookParams, MakeupLayer} from '@exhuman/contracts'
import {humanize} from '~/components/inspector/numbers'
import {matches} from '~/components/inspector/search'
import {currentPick, inputOf, type HistoryStep, type Pick, type StepRole} from '~/components/inspector/steps'
import type {Values} from '~/components/inspector/touched'
import {asOneStep, call, type Call} from '~/components/inspector/calls'
import {FOUNDATION_SHADES, isShadeColor} from './foundation'

export type LookTab = 'skin' | 'eyes' | 'makeup'

export const LOOK_TABS: ReadonlyArray<{readonly id: LookTab; readonly label: string}> = [
  {id: 'skin', label: 'Skin'},
  {id: 'eyes', label: 'Eyes'},
  {id: 'makeup', label: 'Makeup'},
]

export type LookTarget =
  | {readonly _tag: 'Tone'}
  | {readonly _tag: 'Skin'; readonly key: string}
  | {readonly _tag: 'Eyes'; readonly key: string}
  | {readonly _tag: 'Makeup'; readonly layer: MakeupLayer; readonly key: string}

interface LookBase {
  readonly id: string
  readonly tab: LookTab
  readonly group: string
  readonly key: string
  readonly label: string
  readonly target: LookTarget
}

export interface RangeControl extends LookBase {
  readonly _tag: 'Range' | 'Seed' | 'Shade'
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly unit: string
  // The foundation color was set by hand, so it no longer matches the shade.
  readonly overridden?: boolean
}

export interface ColorControl extends LookBase {
  readonly _tag: 'Color'
  readonly value: string
  // Set while the daemon derives this color from the skin tone and a foundation shade.
  readonly shade?: number | undefined
}

export interface ChoiceControl extends LookBase {
  readonly _tag: 'Choice'
  readonly value: string
  readonly options: ReadonlyArray<string>
}

export interface ToggleControl extends LookBase {
  readonly _tag: 'Toggle'
  readonly value: boolean
}

export type LookControl = RangeControl | ColorControl | ChoiceControl | ToggleControl

export interface LookGroup {
  readonly id: string
  readonly tab: LookTab
  readonly name: string
  readonly controls: ReadonlyArray<LookControl>
}

export const TONE_GROUP = 'Tone and finish'
export const EYES_GROUP = 'Procedural eyes'

const toneControl = (tone: string): LookControl => ({
  _tag: 'Color',
  id: 'skin:tone',
  tab: 'skin',
  group: TONE_GROUP,
  key: 'tone',
  label: 'Custom tone',
  target: {_tag: 'Tone'},
  value: tone,
})

const skinControls = (skin: NonNullable<LookParams['skin']>): ReadonlyArray<LookControl> =>
  skin.groups.flatMap(group =>
    group.controls.map((control): LookControl => ({
      ...control,
      _tag: 'Range',
      id: `skin:${control.key}`,
      tab: 'skin',
      group: group.name,
      target: {_tag: 'Skin', key: control.key},
    })),
  )

const eyeControls = (eyes: NonNullable<LookParams['eyes']>): ReadonlyArray<LookControl> =>
  eyes.fields.map((field): LookControl => {
    const base = {
      id: `eyes:${field.key}`,
      tab: 'eyes',
      group: EYES_GROUP,
      key: field.key,
      label: field.label,
      target: {_tag: 'Eyes', key: field.key},
    } as const
    return field.type === 'color'
      ? {...base, _tag: 'Color', value: field.value}
      : {
          ...base,
          _tag: field.max - field.min > 1000 ? 'Seed' : 'Range',
          value: field.value,
          min: field.min,
          max: field.max,
          step: 1,
          unit: '',
        }
  })

// makeup.set documents its ranges but look.params does not report them.
const makeupControl = (
  layer: MakeupLayer,
  key: string,
  value: string | number | boolean,
  types: ReadonlyArray<string>,
): LookControl => {
  const base = {
    id: `makeup:${layer}.${key}`,
    tab: 'makeup',
    group: layer,
    key,
    label: humanize(key),
    target: {_tag: 'Makeup', layer, key},
  } as const
  if (typeof value === 'boolean') return {...base, _tag: 'Toggle', label: 'Wear', value}
  if (typeof value === 'string') {
    return key === 'Type'
      ? {...base, _tag: 'Choice', label: 'Style', value, options: types}
      : {...base, _tag: 'Color', value}
  }
  return key === 'PresetIndex'
    ? {
        ...base,
        _tag: 'Shade',
        label: 'Shade',
        value,
        min: 0,
        max: FOUNDATION_SHADES - 1,
        step: 1,
        unit: '',
      }
    : {...base, _tag: 'Range', value, min: 0, max: 1, step: 0.01, unit: ''}
}

const MAKEUP_LAYERS = ['Foundation', 'Eyes', 'Blush', 'Lips'] as const

const makeupControls = (
  {layers, types}: NonNullable<LookParams['makeup']>,
  tone: string | undefined,
): ReadonlyArray<LookControl> => {
  const {Color, PresetIndex} = layers.Foundation
  const follows = tone !== undefined && isShadeColor(Color, tone, PresetIndex)
  return MAKEUP_LAYERS.flatMap(layer =>
    Object.entries(layers[layer]).map(([key, value]) => {
      const control = makeupControl(layer, key, value, layer === 'Foundation' ? [] : types[layer])
      if (control._tag === 'Shade') return {...control, overridden: !follows}
      return layer === 'Foundation' && control._tag === 'Color' && follows ? {...control, shade: PresetIndex} : control
    }),
  )
}

export const lookControls = (params: LookParams): ReadonlyArray<LookControl> => [
  ...(params.skin === undefined ? [] : [toneControl(params.skin.tone), ...skinControls(params.skin)]),
  ...(params.eyes === undefined ? [] : eyeControls(params.eyes)),
  ...(params.makeup === undefined ? [] : makeupControls(params.makeup, params.skin?.tone)),
]

export const lookValues = (params: LookParams): Values => ({
  ...Object.fromEntries(lookControls(params).map(control => [control.id, control.value])),
  ...(params.skin === undefined ? {} : {'skin:library': params.skin.library}),
  ...(params.eyes === undefined ? {} : {'eyes:source': params.eyes.source ?? 'studio'}),
})

export const EXTRA_LABELS: Readonly<Record<string, string>> = {
  'skin:library': 'Surface',
  'eyes:source': 'Eye preset',
}

export const sameLookControl = (a: LookControl, b: LookControl) => {
  if (a.id !== b.id || a._tag !== b._tag || a.value !== b.value || a.label !== b.label) return false
  if ('min' in a && 'min' in b) {
    return a.min === b.min && a.max === b.max && a.step === b.step && a.overridden === b.overridden
  }
  if (a._tag === 'Color' && b._tag === 'Color') return a.shade === b.shade
  if ('options' in a && 'options' in b) return a.options.join() === b.options.join()
  return true
}

export const groupLook = (controls: ReadonlyArray<LookControl>): ReadonlyArray<LookGroup> => {
  const groups = new Map<string, LookGroup & {readonly controls: Array<LookControl>}>()
  for (const control of controls) {
    const id = `${control.tab}:${control.group}`
    const group = groups.get(id)
    if (group === undefined) {
      groups.set(id, {id, tab: control.tab, name: control.group, controls: [control]})
    } else group.controls.push(control)
  }
  return [...groups.values()]
}

export const findLook = (controls: ReadonlyArray<LookControl>, query: string) =>
  groupLook(controls.filter(control => matches(control, query, control.tab === 'makeup' ? 'makeup' : control.tab)))

export const lookEdit = (target: LookTarget, value: string | number | boolean): Call => {
  switch (target._tag) {
    case 'Tone':
      return call('skin.set', {tone: String(value)})
    case 'Skin':
      return call('skin.set', {values: {[target.key]: Number(value)}})
    case 'Eyes':
      return call('eyes.set', {
        values: {[target.key]: typeof value === 'boolean' ? Number(value) : value},
      })
    case 'Makeup':
      return call('makeup.set', {layer: target.layer, values: {[target.key]: value}})
  }
}

// A foundation color that still follows its shade moves with the skin tone; that is not an edit.
export const wasEdited = (control: LookControl, baseline: Values | undefined) =>
  baseline !== undefined &&
  control.id in baseline &&
  baseline[control.id] !== control.value &&
  !(control._tag === 'Color' && control.shade !== undefined)

const SHADE_ID = 'makeup:Foundation.PresetIndex'

// makeup.set replaces the foundation color whenever the shade is sent along with it, so a color
// that was custom from the start needs a second command, and one that was not comes from the shade.
const revertFoundation = (values: Record<string, string | number | boolean>, baseline: Values): Call | undefined => {
  const {Color, ...rest} = values
  const shade = baseline[SHADE_ID]
  if (Color === undefined) return call('makeup.set', {layer: 'Foundation', values: rest})
  const custom = typeof shade !== 'number' || shade < 0
  return asOneStep([
    ...(custom && Object.keys(rest).length === 0
      ? []
      : [
          call('makeup.set', {
            layer: 'Foundation',
            values: custom ? rest : {...rest, PresetIndex: shade},
          }),
        ]),
    ...(custom ? [call('makeup.set', {layer: 'Foundation', values: {Color}})] : []),
  ])
}

// Every control of a group is served by one command, so a group goes back in one undo step.
export const revertLook = (controls: ReadonlyArray<LookControl>, baseline: Values | undefined): Call | undefined => {
  const [first] = controls
  if (first === undefined || baseline === undefined) return undefined
  const values: Record<string, string | number | boolean> = {}
  for (const control of controls) {
    const value = baseline[control.id]
    if (value === undefined || value === null || !wasEdited(control, baseline)) continue
    if (control.target._tag === 'Tone') return lookEdit(control.target, value)
    values[control.target.key] = value
  }
  if (Object.keys(values).length === 0) return undefined
  const {target} = first
  if (target._tag === 'Makeup') {
    return target.layer === 'Foundation'
      ? revertFoundation(values, baseline)
      : call('makeup.set', {layer: target.layer, values})
  }
  if (target._tag === 'Skin') {
    return call('skin.set', {
      values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value)])),
    })
  }
  return call('eyes.set', {values: values as Record<string, string | number>})
}

const finishRole = (step: HistoryStep): StepRole => {
  if (step.command !== 'skin.set') return {_tag: 'Replaced'}
  const {finish, values} = inputOf(step)
  if (typeof finish === 'string') {
    return {_tag: 'Picked', id: finish, adjusted: values !== undefined}
  }
  return values === undefined ? {_tag: 'Unrelated'} : {_tag: 'Adjusted'}
}

// The daemon names a finish only while it is intact; the history knows which one was tweaked.
export const currentFinish = (
  skin: NonNullable<LookParams['skin']>,
  steps: ReadonlyArray<HistoryStep>,
): Pick | undefined =>
  skin.finish === null ? currentPick(steps, 'look.skin', finishRole) : {id: skin.finish, adjusted: false}

export const currentEyePreset = ({preset}: NonNullable<LookParams['eyes']>): Pick | undefined =>
  preset.left !== null && preset.left === preset.right ? {id: preset.left, adjusted: false} : undefined

// The rows show the left eye, and an edit sets both.
export const unevenEyes = ({fields, sides}: NonNullable<LookParams['eyes']>) =>
  fields.filter(({key}) => sides.left[key] !== sides.right[key]).map(({label}) => label.toLowerCase())

// What "put it back" means: the engine's default where the daemon names one, else the first value.
export const lookDefaults = (params: LookParams): Values => ({
  ...lookValues(params),
  ...Object.fromEntries(
    (params.skin?.groups ?? []).flatMap(group =>
      group.controls.map(control => [`skin:${control.key}`, control.default] as const),
    ),
  ),
  ...Object.fromEntries((params.eyes?.fields ?? []).map(field => [`eyes:${field.key}`, field.default] as const)),
})

export const isWorn = (layer: LookGroup) =>
  layer.controls.some(
    control => (control._tag === 'Toggle' && control.value) || (control._tag === 'Choice' && control.value !== 'None'),
  )
