import type {CommandOutput, LightControl} from '@exhuman/contracts'
import type {Values} from '~/components/inspector/touched'

export type SceneParams = CommandOutput<'scene.params'>

const GROUPS = [
  {name: 'Direction', keys: ['lightAngle', 'keyElevation']},
  {name: 'Levels', keys: ['exposure', 'keyPower', 'fillPower', 'edgePower', 'ambientPower']},
  {name: 'Key light', keys: ['keyShadow', 'keyWarmth']},
] as const

export interface LightGroup {
  readonly name: string
  readonly controls: ReadonlyArray<LightControl>
}

// Controls this panel has not heard of still get a row, at the end.
export const groupLights = (controls: ReadonlyArray<LightControl>): ReadonlyArray<LightGroup> => {
  const known = new Set<string>(GROUPS.flatMap(group => [...group.keys]))
  return [
    ...GROUPS.map(group => ({
      name: group.name,
      controls: controls.filter(control => group.keys.some(key => key === control.key)),
    })),
    {name: 'Other', controls: controls.filter(control => !known.has(control.key))},
  ].filter(group => group.controls.length > 0)
}

export const lightStep = (control: LightControl) => (control.max - control.min <= 10 ? 0.05 : 1)

export const changedLights = (controls: ReadonlyArray<LightControl>) =>
  controls.filter(control => Math.abs(control.value - control.default) >= lightStep(control) / 2)

// Keyed by state path, so `sceneNames` reads these and an event's paths alike.
export const sceneValues = (scene: SceneParams): Values => ({
  'look.light': scene.mood,
  'look.floor': scene.floor,
  'look.backdrop': scene.backdrop,
  'look.style': scene.drawn?.style ?? 'realistic',
  'look.toonLines': scene.drawn?.lines ?? null,
  'look.toonShadow': scene.drawn?.shadow ?? null,
  ...Object.fromEntries(scene.controls.map(control => [`look.${control.key}`, control.value])),
})

export const sceneNames = (changed: ReadonlyArray<string>, controls: ReadonlyArray<LightControl>) => [
  ...new Set(
    changed.flatMap(path => {
      const key = path.startsWith('look.') ? path.slice(5) : ''
      if (key === 'light') return ['the mood']
      if (key === 'floor') return ['Ground shadow']
      if (key === 'backdrop') return ['the backdrop']
      if (key === 'style' || key.startsWith('toon')) return ['the style']
      const control = controls.find(entry => entry.key === key)
      return control === undefined ? [] : [control.label]
    }),
  ),
]
