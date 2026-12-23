// The ids and ranges a call can use, known without a daemon: for `exh guide`, `exh search`,
// `exh describe` and the error messages. catalog.json is generated from the engine's tables by
// `vp run commands:generate`. The daemon stays the judge: this only explains and suggests.
import generated from './catalog.json' with {type: 'json'}

export interface Choice {
  readonly id: string
  readonly name: string
  readonly about: string
}
export interface Control {
  readonly key: string
  readonly label: string
  readonly group: string
  readonly min?: number | undefined
  readonly max?: number | undefined
}

type ChoiceRow = readonly [id: string, name: string, about?: string]
type ControlRow = readonly [key: string, label: string, group: string, min?: number, max?: number]

const choiceRows = generated.choices as unknown as Readonly<Record<string, ReadonlyArray<ChoiceRow>>>
const controlRows = generated.controls as unknown as Readonly<Record<string, ReadonlyArray<ControlRow>>>

/** The studio grooms, starting bodies, clip and eyes that `exh setup` installs. */
const installed: Readonly<Record<string, ReadonlyArray<ChoiceRow>>> = {
  hairstyles: [
    ['Hair_M_BobStraight', 'Bob Straight', 'chin-length straight bob, studio strands'],
    ['Hair_S_Casual', 'Short Casual', "short men's cut, studio strands"],
  ],
  clips: [['Idle', 'Idle']],
  eyes: Array.from({length: 12}, (_, i) => [String(i + 1), `Eye preset ${i + 1}`] as const),
  presets: [
    ['asian', 'Petite', 'small woman with an outfit, the default'],
    ['neutral', 'Neutral', 'plain body without clothes'],
  ],
}

export const CHOICE_KINDS = [...new Set([...Object.keys(installed), ...Object.keys(choiceRows)])]

export const choices = (kind: string): ReadonlyArray<Choice> =>
  [...(installed[kind] ?? []), ...(choiceRows[kind] ?? [])].map(([id, name, about = '']) => ({id, name, about}))

export const choiceIds = (kind: string) => choices(kind).map(choice => choice.id)

/** What body.set takes. The range is what adults measure, in cm; the live limits are in `body.params`. */
export const BODY_CONTROLS: ReadonlyArray<
  Control & {readonly unit: 'cm' | ''; readonly usual?: readonly [low: number, high: number]}
> = [
  {
    key: 'masculine-feminine',
    label: '-2 masculine, 2 feminine; set it first',
    group: 'Global',
    min: -2,
    max: 2,
    unit: '',
  },
  {key: 'muscularity', label: 'muscle', group: 'Global', min: -2, max: 2, unit: ''},
  {key: 'fat', label: 'body fat, weight', group: 'Global', min: -2.5, max: 2.5, unit: ''},
  {key: 'height', label: 'body height', group: 'Global', min: 135, max: 220, unit: 'cm', usual: [160, 182]},
  {
    key: 'across-shoulder',
    label: 'shoulder width',
    group: 'Upper Torso',
    min: 28,
    max: 45,
    unit: 'cm',
    usual: [32, 42],
  },
  {
    key: 'chest',
    label: 'chest or bust circumference',
    group: 'Upper Torso',
    min: 82,
    max: 130,
    unit: 'cm',
    usual: [84, 104],
  },
  {key: 'underbust', label: 'circumference under the bust', group: 'Upper Torso', min: 70, max: 125, unit: 'cm'},
  {key: 'bust-span', label: 'distance between the breasts', group: 'Upper Torso', min: 17, max: 29, unit: 'cm'},
  {key: 'neck-to-waist', label: 'torso length', group: 'Upper Torso', min: 28, max: 43, unit: 'cm'},
  {
    key: 'waist',
    label: 'waist width: the circumference',
    group: 'Lower Torso',
    min: 61,
    max: 135,
    unit: 'cm',
    usual: [64, 90],
  },
  {key: 'high-hip', label: 'circumference at the hip bones', group: 'Lower Torso', min: 73, max: 140, unit: 'cm'},
  {
    key: 'hip',
    label: 'hip width: the widest circumference',
    group: 'Lower Torso',
    min: 87,
    max: 140,
    unit: 'cm',
    usual: [90, 108],
  },
  {key: 'neck', label: 'neck circumference', group: 'Neck', min: 31, max: 49, unit: 'cm'},
  {key: 'neck-length', label: 'neck length', group: 'Neck', min: 6, max: 11, unit: 'cm'},
  {key: 'bicep', label: 'upper arm circumference', group: 'Arms', min: 23, max: 49, unit: 'cm', usual: [25, 36]},
  {key: 'forearm', label: 'forearm circumference', group: 'Arms', min: 19, max: 38, unit: 'cm'},
  {key: 'wrist', label: 'wrist circumference', group: 'Arms', min: 12, max: 24, unit: 'cm'},
  {key: 'upper-arm-length', label: 'upper arm length', group: 'Arms', min: 30, max: 39, unit: 'cm'},
  {key: 'lower-arm-length', label: 'forearm length', group: 'Arms', min: 20, max: 27, unit: 'cm'},
  {key: 'hand-circumference', label: 'hand size', group: 'Arms', min: 17, max: 23, unit: 'cm'},
  {key: 'inseam', label: 'leg length', group: 'Legs', min: 65, max: 100, unit: 'cm', usual: [70, 86]},
  {key: 'thigh', label: 'thigh circumference', group: 'Legs', min: 44, max: 77, unit: 'cm', usual: [48, 62]},
  {key: 'knee', label: 'knee circumference', group: 'Legs', min: 30, max: 46, unit: 'cm'},
  {key: 'calf', label: 'calf circumference', group: 'Legs', min: 30, max: 49, unit: 'cm'},
]

/** Accepted by body.set, for those who know them. */
const MORE_BODY_KEYS = ['shoulder-to-apex', 'front-interscye-length', 'neck-base', 'elbow']
export const BODY_KEYS = [...BODY_CONTROLS.map(control => control.key), ...MORE_BODY_KEYS]

const rows = (table: string): ReadonlyArray<Control> =>
  (controlRows[table] ?? []).map(([key, label, group, min, max]) => ({key, label, group, min, max}))

export const CONTROL_TABLES = ['body.set', ...Object.keys(controlRows)]

/** A table by name: a command, or a command and what it works on (`body.detail glutes`). */
export const controlTable = (table: string): ReadonlyArray<Control> =>
  table === 'body.set' ? BODY_CONTROLS : rows(table)

/** The keys `key=value` takes for this call. Undefined when they are not known here. */
export function controlsFor(command: string, input: Readonly<Record<string, unknown>> = {}) {
  if (command === 'body.detail') {
    const table = rows(`body.detail ${String(input.region)}`)
    return table.length ? table : undefined
  }
  if (input.kind === 'shape') return rows(`${command} shape`)
  // Other groups than `fit` have keys that depend on the garment.
  if (command === 'clothing.fit' && input.group !== undefined && input.group !== 'fit') return undefined
  const table = controlTable(command)
  return table.length ? table : undefined
}

const CHOICE_OF: Readonly<Record<string, string>> = {
  'session.open preset': 'presets',
  'session.reset preset': 'presets',
  'clothing.add garment': 'garments',
  'clothing.look look': 'looks',
  'clothing.fit fabric': 'fabrics',
  'hair.set style': 'hairstyles',
  'beard.set style': 'beards',
  'lashes.set shape': 'lashes',
  'pose.set pose': 'poses',
  'pose.joint joint': 'joints',
  'hands.set preset': 'handPresets',
  'feet.set preset': 'footPresets',
  'face.expression preset': 'expressions',
  'skin.set finish': 'finishes',
  'skin.set library': 'skins',
  'eyes.preset index': 'eyes',
  'scene.light mood': 'lights',
  'animation.play clip': 'clips',
  'render view': 'views',
  'render.sheet views': 'views',
  'render.compare view': 'views',
  'run views': 'views',
}

/** The catalog a field picks from. */
export const choiceKind = (command: string, field: string): string | undefined => CHOICE_OF[`${command} ${field}`]
export const CHOICE_FIELDS = Object.keys(CHOICE_OF)
