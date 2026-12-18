// @ts-nocheck -- phase-1 untyped; remove when typed (batch B05)
import {solveFace} from './face-solve.ts'
self.onmessage = async ({data}) => {
  try {
    globalThis.conformRoot = data.base
    const value = await solveFace(data.parts)
    self.postMessage(
      {value},
      Object.values(value.delta).map(v => v.buffer),
    )
  } catch (error) {
    self.postMessage({error: error.message || 'The face fitting worker stopped.'})
  }
}
