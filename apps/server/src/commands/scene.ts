// Studio lighting and backdrop (saved with the project, used by renders).
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

// [min, max, editor default, label, unit] — the editor's Scene → Light rig rows.
const LIGHT: Record<string, [number, number, number, string, string]> = {
  lightAngle: [-180, 180, 0, 'Light rotation', '°'],
  keyElevation: [-30, 80, 35, 'Key elevation', '°'],
  exposure: [-2, 2, 0, 'Exposure', 'EV'],
  keyPower: [0, 200, 100, 'Key light', '%'],
  fillPower: [0, 200, 100, 'Fill light', '%'],
  edgePower: [0, 200, 100, 'Rim light', '%'],
  ambientPower: [0, 200, 100, 'Ambient light', '%'],
  keyShadow: [0, 100, 76, 'Key shadow strength', '%'],
  keyWarmth: [-100, 100, 0, 'Key warmth', '%'],
}

export const sceneCommands = [
  command({
    name: 'scene.params',
    group: 'scene',
    scope: 'session',
    readOnly: true,
    summary: 'Current studio light mood, every light control with its range, floor and backdrop.',
    input: z.object({}),
    output: z.object({
      mood: z.string().nullable(),
      controls: z.array(z.any()),
      floor: z.any(),
      backdrop: z.string().nullable(),
    }),
    examples: [{cli: '--session hero scene.params'}],
    async run(env) {
      const look = (await env.session.readState()).look ?? {}
      return {
        mood: look.light ?? null,
        controls: Object.entries(LIGHT).map(([key, [min, max, initial, label, unit]]) => ({
          key,
          label,
          unit,
          min,
          max,
          default: initial,
          value: look[key] ?? initial,
        })),
        floor: look.floor ?? null,
        backdrop: look.backdrop ?? null,
      }
    },
  }),
  command({
    name: 'scene.light',
    group: 'scene',
    scope: 'session',
    readOnly: false,
    summary: 'Studio lighting: mood (nocturne, daylight, sand, graphite, softbox) and key/fill/edge/ambient controls.',
    description: `Controls: ${Object.entries(LIGHT)
      .map(([k, [a, b]]) => `${k} ${a}..${b}`)
      .join(', ')}; floor true/false.`,
    input: z.object({
      mood: z.string().optional(),
      values: z.record(z.string(), z.number()).default({}),
      floor: z.boolean().optional(),
    }),
    output: z.object({light: z.any()}),
    positional: ['mood'],
    assignments: 'values',
    examples: [
      {cli: '--session hero scene.light daylight exposure=0.3'},
      {cli: '--session hero scene.light lightAngle=40 keyWarmth=20'},
    ],
    engine: true,
  }),
  command({
    name: 'scene.backdrop',
    group: 'scene',
    scope: 'session',
    readOnly: false,
    summary: 'Solid studio backdrop color (#hex) or "none" for the mood gradient.',
    input: z.object({color: z.union([hexColor, z.literal('none')])}),
    output: z.object({backdrop: z.string().nullable()}),
    positional: ['color'],
    examples: [{cli: '--session hero scene.backdrop #202020'}, {cli: '--session hero scene.backdrop none'}],
    engine: true,
  }),
]
