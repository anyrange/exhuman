// Checked by `tsc -p packages/engine/tsconfig.worker.json` (WebWorker library, no DOM): the
// worker protocols and the shapes they reference must type in a worker, and handlers written the
// way README.md shows must narrow. Never run.
import type {
  FitWorkerRequest,
  MeasurementWorkerRequest,
  MeasurementWorkerResponse,
  SectionWorkerResponse,
  StrandPreviewResponse,
} from '../../src/types/workers.ts'
import type {EpicTables} from '../../src/types/engine.ts'

declare const scope: DedicatedWorkerGlobalScope

scope.onmessage = ({data}: MessageEvent<MeasurementWorkerRequest>) => {
  if ('root' in data) {
    const root: string = data.root
    scope.postMessage({ready: true} satisfies MeasurementWorkerResponse)
    return root
  }
  const raw = data.prior.slice()
  scope.postMessage({id: data.id, targets: data.targets, raw, anchor: undefined} satisfies MeasurementWorkerResponse, [
    raw.buffer,
  ])
}

export function fitKind(data: FitWorkerRequest): string {
  if ('init' in data) return data.init.root
  if ('estimate' in data) return 'estimate'
  return 'joints' in data ? 'joints' : 'request'
}

export function sectionProgress(data: SectionWorkerResponse): number | undefined {
  if ('error' in data) throw Error(data.error)
  if ('progress' in data) return data.progress
  return 'step' in data ? 1 : undefined
}

export function planWords(data: StrandPreviewResponse): Uint32Array | undefined {
  return data.kind === 'continue' ? undefined : data.plan?.words
}

export const tables: EpicTables = {'motion/catalog.json': {}}
