import {templateSolver} from './fit-template.ts'
import type {RuntimeGlobal} from '../types/epic.ts'
import type {FitWorkerMessage} from '../types/conform.ts'

let ready: ReturnType<typeof templateSolver> | undefined
self.onmessage = async ({data}: MessageEvent<FitWorkerMessage>) => {
  const {id} = data
  try {
    if (data.init) {
      ;(globalThis as RuntimeGlobal).conformRoot = data.init.root
      ready = templateSolver(data.init.model)
      self.postMessage({id})
      return
    }
    const runtime = ready!
    const value = data.estimate
      ? runtime.estimate(...data.estimate)
      : data.joints
        ? runtime.jointDeltas(...data.joints)
        : await runtime.run(data.request!)
    const transfer = data.joints
      ? [(value as Float32Array).buffer]
      : Object.values(value)
          .filter(ArrayBuffer.isView)
          .map(a => a.buffer)
    self.postMessage({id, value}, transfer)
  } catch (error) {
    self.postMessage({id, error: String((error as Error | undefined)?.message ?? error)})
  }
}
