import {alignParts} from './alignment.ts'
import {writeDNA} from '../epic/package-writer.ts'
import {readIdentity} from '../epic/identity-files.ts'
import {hash} from '../dna/state.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {CreatorRoot, EditorState} from '../types/state.ts'
import type {AlignmentOptions, FaceConform, FaceParts, FaceSolve, FaceWorkerReply} from '../types/B05.ts'

function solve(parts: FaceParts): Promise<FaceSolve> {
  if (typeof window === 'undefined' || typeof Worker !== 'function')
    return import('./face-solve.ts').then(m => m.solveFace(parts))
  return new Promise<FaceSolve>((resolve, reject) => {
    const worker = new Worker(new URL('./face-worker.ts', import.meta.url), {type: 'module', name: 'Creator face fit'})
    worker.onmessage = ({data}: MessageEvent<FaceWorkerReply>) => {
      worker.terminate()
      if (data.error) reject(Error(data.error))
      else resolve(data.value!)
    }
    worker.onerror = e => {
      worker.terminate()
      reject(Error(e.message || 'The face fitting worker stopped.'))
    }
    const base = new URL(import.meta.env?.BASE_URL || './', document.baseURI).href
    worker.postMessage({base, parts})
  })
}
const names = ['head', 'teeth', 'eyeLeft', 'eyeRight']
export async function conformFace(
  b: EpicEngine,
  settings: EditorState['head'],
  input: Record<string, Float32Array>,
  options: AlignmentOptions = {},
): Promise<FaceConform> {
  const current: Record<string, Float32Array> = b.head!.neutral(settings) as unknown as Record<string, Float32Array>
  const base: Record<string, Float32Array> = input.head
    ? (b.head!.neutral() as unknown as Record<string, Float32Array>)
    : current
  const {parts, transforms} = await alignParts(input, base, options)
  const snapshot: FaceConform['snapshot'] = {}
  let templateFit: unknown,
    diagnostics: FaceConform['diagnostics'] = {}
  if (input.head) {
    const {delta, patches} = await solve(parts)
    templateFit = patches
    for (const id of ['joints', ...names]) {
      const predicted = base[id].map((x: number, i: number) => x + delta[id][i])
      snapshot[id] = parts[id] ?? predicted
      if (parts[id]) {
        let sum = 0,
          max = 0
        for (let i = 0; i < predicted.length; i += 3) {
          const x = predicted[i] - parts[id][i],
            y = predicted[i + 1] - parts[id][i + 1],
            z = predicted[i + 2] - parts[id][i + 2]
          const d = x * x + y * y + z * z
          sum += d
          max = Math.max(max, d)
        }
        diagnostics[id] = {rmsMm: 10 * Math.sqrt((sum * 3) / predicted.length), maxMm: 10 * Math.sqrt(max)}
      }
    }
  } else {
    // Standalone eye or teeth replacements must never pull the head toward
    // a second solve. Retain every untouched mesh and the current bind pose.
    for (const id of ['joints', ...names, 'eyelashes']) snapshot[id] = parts[id] ?? current[id]
    templateFit = settings.templateFit
  }
  return {snapshot, templateFit, transforms, diagnostics}
}
export async function bakeFace(b: EpicEngine, fit: Pick<FaceConform, 'snapshot' | 'templateFit'>, name: string) {
  // Reuse the native DNA writer and import validator. The only persisted
  // mesh attachment is the validated DNA. A project stores region variables
  // separately so detail can be attenuated or blended after reopening.
  const ids = ['head', 'teeth', 'eyeLeft', 'eyeRight', 'joints', 'eyelashes']
  const p = Float32Array.from(ids.filter(k => fit.snapshot[k]).flatMap(k => Array.from(fit.snapshot[k])))
  const digest = await hash(p as unknown as Uint8Array)
  if (!digest) throw Error('Use HTTPS or localhost to register a facial identity.')
  const key = b.head!.registerNeutral('dna:' + digest, fit.snapshot)
  const bytes = await writeDNA(b, 'face', null as unknown as EpicFrame, {name, head: {preset: key}} as EditorState, {
    includeMetadata: false,
  })
  const result = await readIdentity(b as unknown as CreatorRoot, 'face', bytes)
  const head = {...result.head}
  if (fit.templateFit) head.templateFit = fit.templateFit
  return {head, bytes, name}
}
