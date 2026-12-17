// @ts-nocheck -- phase-1 untyped; remove when typed (batch P2)
import {h, div, span, attr, clamp, button} from './ui.ts'
import {allExpressionPresets} from '../head/catalog.ts'
import './gaze.css'

// The rig labels horizontal motion from the subject's point of view.
export function setGaze(head, x, y) {
  if (typeof head.expression === 'string') head.expression = {...allExpressionPresets[head.expression]?.values}
  head.expression ??= {}
  Object.assign(head.expression, {lookX: x, lookY: y})
  for (const key of Object.keys(head.rawExpression || {})) {
    if (/^(CTRL_expressions\.)?eyeLook(Up|Down|Left|Right)[LR]$/.test(key)) delete head.rawExpression[key]
  }
}

export function gazePad(read, change) {
  const dot = span('gaze-dot')
  const pad = attr(div('gaze-target', dot), {
    tabindex: 0,
    role: 'group',
    'aria-label': 'Gaze target. Drag or use arrow keys. Home centers the gaze.',
  })
  const label = span('gaze-value')
  const reset = button('Center gaze', () => apply(0, 0, 'commit'), 'RotateCcw')
  const root = div('gaze-control', div('gaze-caption', h('strong', '', 'Gaze'), label, reset), pad)
  let x, y
  function refresh() {
    const e = read()
    const values = typeof e === 'string' ? allExpressionPresets[e]?.values : e
    x = values?.lookX || 0
    y = values?.lookY || 0
    dot.style.left = 50 - 46 * x + '%'
    dot.style.top = 50 - 40 * y + '%'
    label.textContent = Math.round(-100 * x) + ' / ' + Math.round(100 * y)
  }
  const norm = t => Math.round(100 * clamp(t, -1, 1)) / 100
  function apply(u, v, phase) {
    change(norm(u), norm(v), phase)
    refresh()
  }
  function point(e) {
    const box = pad.getBoundingClientRect()
    apply((0.5 - (e.clientX - box.left) / box.width) / 0.46, (0.5 - (e.clientY - box.top) / box.height) / 0.4, 'drag')
  }
  pad.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return
    pad.setPointerCapture(e.pointerId)
    point(e)
  }
  pad.onpointermove = e => {
    if (pad.hasPointerCapture(e.pointerId)) point(e)
  }
  pad.onlostpointercapture = () => apply(x, y, 'end')
  pad.onkeydown = e => {
    const step = e.shiftKey ? 0.2 : 0.04
    const delta = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
      Home: [-x, -y],
    }[e.key]
    if (!delta) return
    e.preventDefault()
    apply(x + delta[0], y + delta[1], 'commit')
  }
  refresh()
  return {root, refresh}
}
