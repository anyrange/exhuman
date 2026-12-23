import type {SettleResult} from './settle.ts'
import type {SettleRequest} from './settle-garment.ts'

type Reply = {progress: number} | {error: string} | SettleResult

/** Settles one garment in a worker of its own, so the page keeps drawing. Aborting ends the worker. */
export function runSettle(
  request: SettleRequest,
  signal: AbortSignal,
  progress?: (value: number) => void,
): Promise<SettleResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(Error('Settling was cancelled.'))
    const worker = new Worker(new URL('./settle-worker.ts', import.meta.url), {type: 'module'})
    const end = () => {
      worker.terminate()
      signal.removeEventListener('abort', cancel)
    }
    const cancel = () => {
      end()
      reject(Error('Settling was cancelled.'))
    }
    signal.addEventListener('abort', cancel)
    worker.onmessage = ({data}: MessageEvent<Reply>) => {
      if ('progress' in data) return progress?.(data.progress)
      end()
      if ('error' in data) reject(Error(data.error))
      else resolve(data)
    }
    worker.onerror = event => {
      end()
      reject(Error(event.message || 'The settling worker failed to start.'))
    }
    worker.postMessage(request)
  })
}
