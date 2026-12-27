// Studio lighting and backdrop (saved with the project, used by renders).
import {LIGHT_CONTROLS} from '@exhuman/contracts'
import * as Effect from 'effect/Effect'
import {section} from '../journal.ts'
import type {SessionHandlers} from './handler.ts'

export const sceneHandlers: SessionHandlers = {
  'scene.params': ({session}) =>
    Effect.map(session.readState, state => {
      const look = section(state, 'look')
      return {
        mood: look.light ?? null,
        controls: Object.entries(LIGHT_CONTROLS).map(([key, {min, max, initial, label, unit}]) => ({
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
        drawn: {style: look.style ?? 'realistic', lines: look.toonLines ?? 50, shadow: look.toonShadow ?? 100},
      }
    }),
}
