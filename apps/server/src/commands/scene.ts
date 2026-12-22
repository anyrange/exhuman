// Studio lighting and backdrop (saved with the project, used by renders).
import {LIGHT_CONTROLS} from '@exhuman/contracts'
import type {Handlers} from './handler.ts'

export const sceneHandlers: Handlers = {
  async 'scene.params'(env) {
    const look = (await env.session.readState()).look ?? {}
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
    }
  },
}
