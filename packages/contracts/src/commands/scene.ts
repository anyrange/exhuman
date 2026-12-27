import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {HexColor, withDefault} from '../primitives.ts'

export const LIGHT_CONTROLS = {
  lightAngle: {min: -180, max: 180, initial: 0, label: 'Light rotation', unit: '°'},
  keyElevation: {min: -30, max: 80, initial: 35, label: 'Key elevation', unit: '°'},
  exposure: {min: -2, max: 2, initial: 0, label: 'Exposure', unit: 'EV'},
  keyPower: {min: 0, max: 200, initial: 100, label: 'Key light', unit: '%'},
  fillPower: {min: 0, max: 200, initial: 100, label: 'Fill light', unit: '%'},
  edgePower: {min: 0, max: 200, initial: 100, label: 'Rim light', unit: '%'},
  ambientPower: {min: 0, max: 200, initial: 100, label: 'Ambient light', unit: '%'},
  keyShadow: {min: 0, max: 100, initial: 76, label: 'Key shadow strength', unit: '%'},
  keyWarmth: {min: -100, max: 100, initial: 0, label: 'Key warmth', unit: '%'},
} as const

export const LightControl = Schema.Struct({
  key: Schema.String,
  label: Schema.String,
  unit: Schema.String,
  min: Schema.Finite,
  max: Schema.Finite,
  default: Schema.Finite,
  value: Schema.Finite,
})
export type LightControl = typeof LightControl.Type

/** How the character is drawn. */
export const SCENE_STYLES = ['realistic', 'toon'] as const
export const SceneStyle = Schema.Literals(SCENE_STYLES)
export type SceneStyle = typeof SceneStyle.Type
const Percent = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100}))
const StyleState = Schema.Struct({style: SceneStyle, lines: Percent, shadow: Percent})

export const sceneParams = defineCommand({
  name: 'scene.params',
  group: 'scene',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'Current mood, light controls with ranges, floor, backdrop and style.',
  input: Schema.Struct({}),
  output: Schema.Struct({
    mood: Schema.NullOr(Schema.String),
    controls: Schema.Array(LightControl),
    floor: Schema.NullOr(Schema.Boolean).annotate({
      description: 'Ground shadow; null means never set, which the editor draws as on',
    }),
    backdrop: Schema.NullOr(Schema.String),
    drawn: Schema.optionalKey(StyleState).annotate({description: 'How the character is drawn: scene.style'}),
  }),
  examples: [{cli: '--session hero scene.params'}],
})

const LightValue = Schema.optionalKey(Schema.Finite)

export const LightState = Schema.Struct({
  mood: Schema.optionalKey(Schema.String),
  floor: Schema.optionalKey(Schema.Boolean),
  lightAngle: LightValue,
  keyElevation: LightValue,
  exposure: LightValue,
  keyPower: LightValue,
  fillPower: LightValue,
  edgePower: LightValue,
  ambientPower: LightValue,
  keyShadow: LightValue,
  keyWarmth: LightValue,
}).annotate({description: 'The stored light settings; a key that was never set is absent'})
export type LightState = typeof LightState.Type

export const sceneLight = defineCommand({
  name: 'scene.light',
  group: 'scene',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Studio light: a mood, and key/fill/edge/ambient controls.',
  description: `Controls: ${Object.entries(LIGHT_CONTROLS)
    .map(([key, control]) => `${key} ${control.min}..${control.max}`)
    .join(', ')}; floor true/false.`,
  input: Schema.Struct({
    mood: Schema.optionalKey(Schema.String),
    values: Schema.Record(Schema.String, Schema.Finite).pipe(withDefault({})),
    floor: Schema.optionalKey(Schema.Boolean),
  }),
  output: Schema.Struct({light: LightState}),
  positional: ['mood'],
  assignments: 'values',
  examples: [
    {cli: '--session hero scene.light daylight exposure=0.3'},
    {cli: '--session hero scene.light lightAngle=40 keyWarmth=20'},
  ],
})

export const sceneStyle = defineCommand({
  name: 'scene.style',
  group: 'scene',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Draw it realistic or toon.',
  description: [
    'toon: two flat tones per colour, ink lines and hair as closed locks, in every render and view.',
    'The character itself stays the same, and realistic brings the old picture back. Light from the side',
    '(scene.light lightAngle=-40) gives the shadow a clear shape. Exports are not affected: for a file in this',
    'style, use export game --textures none. Go back to realistic before comparing with or matching a photo.',
  ].join('\n'),
  input: Schema.Struct({
    style: Schema.optionalKey(SceneStyle),
    lines: Schema.optionalKey(Percent.annotate({description: 'toon: thickness of the ink lines, 0 for none (50)'})),
    shadow: Schema.optionalKey(Percent.annotate({description: 'toon: depth of the shadow tone (100)'})),
  }),
  output: StyleState,
  positional: ['style'],
  examples: [{cli: '--session hero scene.style toon'}, {cli: '--session hero scene.style toon --lines 80 --shadow 60'}],
})

export const sceneBackdrop = defineCommand({
  name: 'scene.backdrop',
  group: 'scene',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Solid backdrop color (#hex) or "none" for the mood gradient.',
  input: Schema.Struct({color: Schema.Union([HexColor, Schema.Literal('none')])}),
  output: Schema.Struct({backdrop: Schema.NullOr(Schema.String)}),
  positional: ['color'],
  examples: [{cli: '--session hero scene.backdrop #202020'}, {cli: '--session hero scene.backdrop none'}],
})

export const sceneCommands = [sceneParams, sceneLight, sceneStyle, sceneBackdrop] as const
