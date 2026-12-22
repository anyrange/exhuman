import {solveFace} from './face-solve.ts'
import type {RuntimeGlobal} from '../types/epic.ts'
import type {FaceWorkerMessage} from '../types/conform.ts'
self.onmessage = async ({data}: MessageEvent<FaceWorkerMessage>) => {
  try {
    ;(globalThis as RuntimeGlobal).conformRoot = data.base
    const value = await solveFace(data.parts)
    self.postMessage(
      {value},
      Object.values(value.delta).map(v => v.buffer),
    )
  } catch (error) {
    self.postMessage({error: (error as Error).message || 'The face fitting worker stopped.'})
  }
}
