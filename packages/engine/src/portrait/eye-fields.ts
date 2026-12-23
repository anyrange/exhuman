// The controls of the eyes. Without imports of the installed tables, so that tools can read the list.
import {appearanceControls} from './complexion.ts'
import type {EyeField} from '../types/portrait.ts'

const extra = [
  ['eyeInnerColor', 'Inner color', '#c5843e'],
  ['eyeInnerMix', 'Inner pigment', 0],
  ['eyeFibres', 'Radial fibres', 50],
  ['eyeFractal', 'Fractal detail', 50],
  ['eyeCrypts', 'Crypt depth', 50],
  ['eyeFurrows', 'Contraction furrows', 50],
  ['eyeRelief', 'Surface relief', 50],
  ['eyeRotation', 'Iris rotation', 0, 360],
  ['eyeSeed', 'Pattern seed', 0, 99999],
].map(([id, label, value, max = 100]) => ({id, label, default: value, min: 0, max, step: 1}) as EyeField)
export const eyeFields: Record<string, EyeField> = Object.fromEntries(
  [...appearanceControls.filter(c => c.group === 'Eyes'), ...extra].map(c => [c.id, c]),
)
