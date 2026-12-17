// @ts-nocheck -- phase-1 untyped; remove when typed (batch B05)
import {templateSolver} from './fit-template.ts'

let ready
self.onmessage = async ({data}) => {
  const {id} = data
  try {
    if (data.init) {
      globalThis.conformRoot = data.init.root
      ready = templateSolver(data.init.model)
      self.postMessage({id})
      return
    }
    const runtime = ready
    const value = data.estimate
      ? runtime.estimate(...data.estimate)
      : data.joints
        ? runtime.jointDeltas(...data.joints)
        : await runtime.run(data.request)
    const transfer = data.joints
      ? [value.buffer]
      : Object.values(value)
          .filter(ArrayBuffer.isView)
          .map(a => a.buffer)
    self.postMessage({id, value}, transfer)
  } catch (error) {
    self.postMessage({id, error: String(error?.message ?? error)})
  }
}
