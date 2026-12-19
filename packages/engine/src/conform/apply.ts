// A template operation commits exactly once. Read, validate, fit and
// round-trip each DNA first. A bad part cannot replace an open character.
import {calculate, faceSettings} from '../app/models.ts'
import {digitControls} from '../extremities/index.ts'
import {templatePackage, layout, slots} from './topology.ts'
import {matchTemplate} from './match.ts'
import {conformFace, bakeFace} from './face.ts'
import {conformBody, bakeBody, rigFromFile} from './body.ts'
import type {DocumentSlice, RuntimeSlice} from '../types/context.ts'
import type {EngineRoot, EpicEngine} from '../types/engine.ts'
import type {AttachmentRef, EditorState} from '../types/state.ts'
import type {
  BodyConform,
  ConformEditor,
  ConformMesh,
  ConformOptions,
  ConformPart,
  ConformParts,
  ConformReport,
  DigitControlRef,
  NeutralFrame,
} from '../types/B05.ts'

export function neutralFrame(
  ctx: Pick<DocumentSlice, 'snapshot'> & Pick<RuntimeSlice, 'runtime' | 'activeFile'>,
): NeutralFrame {
  const s = ctx.snapshot()
  s.head.expression = {}
  s.head.rawExpression = {}
  s.pose = 'a'
  s.amount = 100
  s.angles = {}
  s.translations = {}
  s.poseOffsets = null
  const body = ctx.activeFile ? {...ctx.runtime.root, evaluate: ctx.activeFile.evaluate} : ctx.runtime.root
  const m = calculate(body as EngineRoot, s)
  return {
    s,
    restPositions: m.restPositions.slice(),
    restJoints: m.restJoints.slice(),
    restRotations: m.restRotations.slice(),
  }
}
export async function templates(
  ctx: Pick<DocumentSlice, 'snapshot'> & Pick<RuntimeSlice, 'runtime' | 'activeFile'>,
): Promise<Uint8Array> {
  const {s, restPositions} = neutralFrame(ctx)
  return templatePackage(
    restPositions,
    (ctx.runtime.root as EpicEngine).head!.neutral(s.head) as unknown as Record<string, Float32Array>,
  )
}
const bounds = (p: ArrayLike<number>, k: number): [number, number] => {
  let lo = Infinity,
    hi = -Infinity
  for (let i = k; i < p.length; i += 3) {
    lo = Math.min(lo, p[i])
    hi = Math.max(hi, p[i])
  }
  return [lo, hi]
}
function dimensions(p: ArrayLike<number>): number[] {
  return [0, 1, 2].map(k => {
    const [a, b] = bounds(p, k)
    return b - a
  })
}
export function units(mesh: ConformMesh, slot: string, mode: ConformOptions['units'] = 'auto'): number {
  if (mesh.format === 'GLB') return 1
  if (mode !== 'auto') return {cm: 1, m: 100, mm: 0.1}[mode]
  const target = (
    {combined: 166, body: 144, head: 29, eyeLeft: 2.5, eyeRight: 2.5, teeth: 7.8} as Record<string, number>
  )[slot]
  const span = Math.max(...dimensions(mesh.positions))
  return [1, 0.1, 100].sort(
    (a, b) => Math.abs(Math.log((a * span) / target)) - Math.abs(Math.log((b * span) / target)),
  )[0]
}
export async function preparePart(b: EpicEngine, mesh: ConformMesh, slot: string, options: ConformOptions = {}) {
  const t = await layout(slot)
  const factor = units(mesh, slot, options.units)
  const p = factor === 1 ? mesh.positions : mesh.positions.map(x => x * factor)
  const matched = matchTemplate({...mesh, positions: p}, t, options)
  const spans = dimensions(matched.positions)
  const body = slot === 'body' || slot === 'combined'
  if (!spans.every(x => x > 0.01 && Number.isFinite(x))) throw Error('This mesh is flat or has no size.')
  if (body && (spans[1] < 30 || spans[1] > 380)) throw Error('Check the OBJ units. The body should be upright along Y.')
  const rig = body && rigFromFile(b, mesh)
  return {...matched, mesh, factor, spans, rig: !!rig, count: t.count}
}
export async function inferSlot(mesh: ConformMesh, name = ''): Promise<string> {
  const n = mesh.triangles.length / 3
  for (const slot of Object.keys(slots)) {
    if ((await layout(slot)).triangleCount !== n) continue
    return slot === 'eyeLeft' && /right|_r\b/i.test(name + ' ' + mesh.name) ? 'eyeRight' : slot
  }
  throw Error(
    'This mesh has ' +
      n.toLocaleString('en-US') +
      ' triangles. Select a Creator LOD 0 template or download the template set.',
  )
}
function applyBodyState(s: EditorState, source: EditorState, metadata: AttachmentRef): void {
  for (const key of [
    'preset',
    'scale',
    'prior',
    'targets',
    'solved',
    'sourceRaw',
    'blend',
    'layers',
    'bodyDelta',
    'custom',
    'clean',
    'detail',
    'parametric',
  ] as const)
    (s as unknown as Record<string, unknown>)[key] = structuredClone(source[key])
  s.reference = true
  s.parametric = true
  for (const side of [s.digits, s.digits.left, s.digits.right]) {
    if (!side) continue
    for (const control of digitControls as DigitControlRef[])
      if (control.kind === 'shape') delete (side as Record<string, unknown>)[control.id]
  }
  s.attachments.body = metadata
}
export async function buildConform(
  ctx: Pick<DocumentSlice, 'snapshot'> & Pick<RuntimeSlice, 'runtime' | 'activeFile'>,
  parts: ConformParts,
  options: ConformOptions = {},
  progress: (message: string) => void = () => {},
) {
  const b = ctx.runtime.root as EpicEngine,
    s = ctx.snapshot(),
    now = neutralFrame(ctx)
  const bodyPart = !options.isolate && (parts.combined || parts.body)
  if (!bodyPart && !['head', 'teeth', 'eyeLeft', 'eyeRight'].some(key => parts[key]))
    throw Error('Choose a template to fit.')
  if (parts.combined && parts.body) throw Error('Use a full character or a separate body.')
  const {saveAsset} = await import('../app/storage.ts')
  const report: ConformReport = {name: s.name, source: Object.keys(parts)}
  let body: BodyConform | undefined, face: Awaited<ReturnType<typeof bakeFace>> | undefined
  if (bodyPart) {
    progress(options.fitPose ? 'Recovering the neutral pose…' : 'Fitting the body…')
    body = bodyPart.customFit ?? (await conformBody(b, bodyPart, options))
    report.body = body.diagnostics
  }
  let input: Record<string, Float32Array> = {}
  for (const id of ['head', 'teeth', 'eyeLeft', 'eyeRight']) if (parts[id]?.positions) input[id] = parts[id].positions!
  // A welded head is expressed in body space. Align its neutral vertices
  // into the rig calibration frame before choosing a facial identity.
  if (body && parts.combined && options.fitCombinedHead && !input.head && options.replaceMesh !== false) {
    input.head = body.restPositionsCm.slice(0, 24049 * 3)
  }
  if (body?.face || parts.head?.customFace || Object.keys(input).length) {
    progress(input.head ? 'Fitting 22 facial regions…' : 'Aligning face parts…')
    const fit = body?.face ?? parts.head?.customFace ?? (await conformFace(b, now.s.head, input, options))
    report.face = fit.diagnostics
    report.alignment = fit.transforms
    progress('Checking face DNA…')
    face = await bakeFace(b, fit, s.name + ' · Face')
    s.head = {...faceSettings(), ...face.head, expression: s.head.expression, rawExpression: s.head.rawExpression}
    s.attachments.face = await saveAsset(face.bytes, face.name + '.dna')
  }
  if (body) {
    progress('Checking body DNA…')
    const head = parts.combined && !parts.head ? {...s.head, expression: {}, rawExpression: {}} : now.s.head
    const result = await bakeBody(b, body, s.name, now, {...options, head})
    const meta = await saveAsset(result.bytes, s.name + ' · Body.dna')
    applyBodyState(s, result.state, meta)
    if ((bodyPart as ConformPart).customFit) s.bodyDelta = options.bodyDelta ?? 1
    report.scale = body.scale
  }
  return {state: s, report, body: !!body, face: !!face}
}
export async function commitConform(
  ctx: Pick<DocumentSlice, 'snapshot' | 'saveId' | 'replace' | 'notify'> &
    Pick<RuntimeSlice, 'runtime' | 'activeFile'> &
    ConformEditor,
  parts: ConformParts,
  options?: ConformOptions,
  progress?: (message: string) => void,
): Promise<ConformReport> {
  const {state, report, body, face} = await buildConform(ctx, parts, options, progress)
  progress?.('Restoring pose and wardrobe…')
  await ctx.replace(state, {
    id: ctx.saveId,
    keep: true,
    fit: body || face,
    tab: body ? 'Body' : 'Face',
    sub: body ? 'Params' : 'Shape',
  })
  ctx.marker = null
  ctx.gauge = null
  ctx.lastConform = report
  ctx.drawer(null)
  const description = body && face ? 'Body and face' : body ? 'Body' : 'Face'
  ctx.notify(description + ' fitted · Undo to restore the previous shape.')
  return report
}
