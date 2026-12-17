// Studio lighting and backdrop (saved with the project, used by renders).
import {z} from 'zod'
import {command, hexColor} from '../spec.ts'

const LIGHT: Record<string, [number, number]> = {
  lightAngle: [-180, 180], keyElevation: [-30, 80], exposure: [-2, 2], keyPower: [0, 200], fillPower: [0, 200],
  edgePower: [0, 200], ambientPower: [0, 200], keyShadow: [0, 100], keyWarmth: [-100, 100],
}

export const sceneCommands = [
  command({
    name: 'scene.light', group: 'scene', scope: 'session', readOnly: false, mcp: true,
    summary: 'Studio lighting: mood (nocturne, daylight, sand, graphite, softbox) and key/fill/edge/ambient controls.',
    description: `Controls: ${Object.entries(LIGHT).map(([k, [a, b]]) => `${k} ${a}..${b}`).join(', ')}; floor true/false.`,
    input: z.object({
      mood: z.string().optional(),
      values: z.record(z.string(), z.number()).default({}),
      floor: z.boolean().optional(),
    }),
    output: z.object({light: z.any()}),
    positional: ['mood'],
    assignments: 'values',
    examples: [{cli: '--session hero scene.light daylight exposure=0.3'}, {cli: '--session hero scene.light lightAngle=40 keyWarmth=20'}],
    page: async (h: any, input: any) => {
      await h.idle()
      const {ctx, modules: m} = h
      const ranges: Record<string, [number, number]> = {
        lightAngle: [-180, 180], keyElevation: [-30, 80], exposure: [-2, 2], keyPower: [0, 200], fillPower: [0, 200],
        edgePower: [0, 200], ambientPower: [0, 200], keyShadow: [0, 100], keyWarmth: [-100, 100],
      }
      if (input.mood && !m.moods[input.mood]) throw Error('Unknown mood "' + input.mood + '". Valid: ' + Object.keys(m.moods).join(', '))
      for (const [k, v] of Object.entries(input.values) as [string, number][]) {
        const r = ranges[k]
        if (!r) throw Error('Unknown light control "' + k + '". Valid: ' + Object.keys(ranges).join(', '))
        if (v < r[0] || v > r[1]) throw Error(k + ' must be within ' + r[0] + '–' + r[1] + '.')
      }
      await h.edit((s: any) => {
        if (input.mood) s.look.light = input.mood
        Object.assign(s.look, input.values)
        if (input.floor != null) s.look.floor = input.floor
      }, {panel: true})
      const l = ctx.s.look
      return {light: {mood: l.light, floor: l.floor, ...Object.fromEntries(Object.keys(ranges).map(k => [k, l[k]]))}}
    },
  }),
  command({
    name: 'scene.backdrop', group: 'scene', scope: 'session', readOnly: false,
    summary: 'Solid studio backdrop color (#hex) or "none" for the mood gradient.',
    input: z.object({color: z.union([hexColor, z.literal('none')])}),
    output: z.object({backdrop: z.string().nullable()}),
    positional: ['color'],
    examples: [{cli: '--session hero scene.backdrop #202020'}, {cli: '--session hero scene.backdrop none'}],
    page: async (h: any, input: any) => {
      await h.edit((s: any) => { if (input.color === 'none') delete s.look.backdrop; else s.look.backdrop = input.color })
      return {backdrop: h.ctx.s.look.backdrop ?? null}
    },
  }),
]
