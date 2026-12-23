// The names of the poses. Without imports of the installed tables, so that tools can read the list.
import {templates} from './templates.ts'
export const poses = {
  study: 'Studio',
  relaxed: 'Relaxed',
  a: 'A-pose',
  t: 'T-pose',
  contrapposto: 'Contrapposto',
  stride: 'Stride',
  squat: 'Squat',
  reach: 'Reach',
  ...Object.fromEntries(Object.entries(templates).map(([id, v]) => [id, v.label])),
}
export const poseChoices = (poses: Record<string, string>) => Object.entries(poses).filter(([id]) => id !== 'sitting')
