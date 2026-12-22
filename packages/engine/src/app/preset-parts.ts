import {digitControls} from '../extremities/index.ts'
import {normalizeProject, labelOf} from './storage.ts'
import {stateFor} from './runtime.ts'
import type {DocumentSlice, RuntimeSlice} from '../types/context.ts'
import type {EditorState} from '../types/state.ts'
import type {PresetUi, ProjectJson, SavedProject} from '../types/app.ts'

const copy = structuredClone
const bodyFields: (keyof EditorState)[] = [
  'preset',
  'scale',
  'prior',
  'targets',
  'fitTargets',
  'sourceRaw',
  'solved',
  'layers',
  'blend',
  'bodyDelta',
  'parametric',
  'custom',
  'detail',
  'clean',
]
function attachment(dst: EditorState, src: EditorState, key: string): void {
  if (src.attachments?.[key]) dst.attachments[key] = copy(src.attachments[key])
  else delete dst.attachments[key]
}
// Full-weight replacement at the project boundary. Keep the receiving
// presentation, expression, rig pose, name and project ID. In particular,
// never transplant a body attachment when the user has selected Head only.
export function applyParts(current: EditorState, source: EditorState, part: string): EditorState {
  if (!['head', 'body', 'both'].includes(part) || current.engine !== 'epic' || source.engine !== 'epic')
    throw Error('Choose a MetaHuman preset to apply individual parts.')
  const state: ProjectJson = copy(current)
  if (part !== 'body') {
    const {expression, rawExpression} = state.head
    state.head = {...copy(source.head), expression, rawExpression}
    attachment(state, source, 'face')
  }
  if (part !== 'head') {
    for (const k of bodyFields) state[k] = copy(source[k])
    attachment(state, source, 'body')
    for (const side of [null, 'left', 'right'] as const) {
      const from: ProjectJson = side ? source.digits[side] : source.digits,
        to: ProjectJson = side ? state.digits[side] : state.digits
      if (side) {
        if (from.relax) to.relax = copy(from.relax)
        else delete to.relax
      }
      for (const c of digitControls)
        if (c.kind === 'shape') {
          if (Object.hasOwn(from, c.id)) to[c.id] = from[c.id]
          else delete to[c.id]
        }
    }
  }
  return state
}

export function presetChoices(
  ctx: Pick<DocumentSlice, 's' | 'snapshot' | 'saveId' | 'replace' | 'task' | 'notify'> &
    Pick<RuntimeSlice, 'library'> &
    PresetUi,
  id: string,
  saved?: SavedProject | null,
) {
  if (ctx.s.engine !== 'epic' || (saved && saved.state.engine !== 'epic')) return []
  const name = saved?.state.name ?? labelOf(id)
  const head = !!saved || !!ctx.library!.get(id)?.faceId
  const use = (part: string) =>
    ctx.task('Applying ' + name + '…', async () => {
      const next = saved ? normalizeProject(saved.state, ctx.library) : stateFor(id, 'epic', ctx.library)
      const state = applyParts(ctx.snapshot(), next, part)
      const idBefore = ctx.saveId
      await ctx.replace(state, {id: idBefore, fit: false, keep: true})
      if (part !== 'body') {
        ctx.marker = null
        ctx.gauge = null
        ctx.panel(true)
      }
      ctx.drawer(null)
      ctx.notify(name + ' · ' + {head: 'Head', body: 'Body', both: 'Head and body'}[part] + ' applied')
    })
  const actions = []
  if (head) actions.push(['Apply head only', 'ScanFace', () => use('head')])
  actions.push(['Apply body only', 'PersonStanding', () => use('body')])
  if (head) actions.push(['Apply head and body', 'UserRound', () => use('both')])
  return actions
}
