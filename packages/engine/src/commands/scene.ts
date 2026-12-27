import {LIGHT_CONTROLS} from '@exhuman/contracts'
import {moods} from '../studio/rig-light.ts'
import type {LightMoodId} from '../types/stage.ts'
import {checkRange, pick} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

const lights: Readonly<Record<string, {min: number; max: number}>> = LIGHT_CONTROLS
function moodNamed(name: string): LightMoodId {
  if (!(name in moods)) throw Error('Unknown mood "' + name + '". Valid: ' + Object.keys(moods).join(', '))
  return name as LightMoodId
}

export const sceneHandlers = {
  'scene.light': async (h, input) => {
    const {ctx} = h
    const {floor, values} = input
    const mood = input.mood ? moodNamed(input.mood) : null
    for (const [k, v] of Object.entries(values)) {
      const range = lights[k]
      if (!range) throw Error('Unknown light control "' + k + '". Valid: ' + Object.keys(lights).join(', '))
      checkRange(k, v, range)
    }
    await h.edit(
      s => {
        if (mood) s.look.light = mood
        Object.assign(s.look, values)
        if (floor != null) s.look.floor = floor
      },
      {panel: true},
    )
    const l = ctx.s.look
    return {light: {mood: l.light, floor: l.floor, ...pick(l, Object.keys(lights))}}
  },

  'scene.style': async (h, input) => {
    await h.edit(
      s => {
        const {look} = s
        if (input.style === 'toon') look.style = 'toon'
        else if (input.style) delete look.style
        if (input.lines !== undefined) look.toonLines = input.lines
        if (input.shadow !== undefined) look.toonShadow = input.shadow
      },
      {panel: true},
    )
    const {style, toonLines = 50, toonShadow = 100} = h.ctx.s.look
    return {style: style ?? ('realistic' as const), lines: toonLines, shadow: toonShadow}
  },

  'scene.backdrop': async (h, input) => {
    await h.edit(s => {
      if (input.color === 'none') delete s.look.backdrop
      else s.look.backdrop = input.color
    })
    return {backdrop: h.ctx.s.look.backdrop ?? null}
  },
} satisfies CommandHandlers
