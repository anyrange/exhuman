import {allExpressionPresets} from '../head/catalog.ts'
import type {HeadSettings} from '../types/state.ts'

/** Aim the eyes. The rig labels horizontal motion from the subject's point of view. */
export function setGaze(head: HeadSettings, x: number, y: number): void {
  if (typeof head.expression === 'string') head.expression = {...allExpressionPresets[head.expression]?.values}
  head.expression ??= {}
  Object.assign(head.expression, {lookX: x, lookY: y})
  for (const key of Object.keys(head.rawExpression || {})) {
    if (/^(CTRL_expressions\.)?eyeLook(Up|Down|Left|Right)[LR]$/.test(key)) delete head.rawExpression![key]
  }
}
