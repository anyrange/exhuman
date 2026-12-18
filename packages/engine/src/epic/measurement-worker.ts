import {readRuntime} from './package-reader.ts'
import {readEpic} from './archive.ts'
import {createNativeBody} from './native.ts'
import {createShape} from './shape.ts'
import type {NativeBody, ShapeFitter} from '../types/engine.ts'
import type {MeasurementWorkerResponse} from '../types/workers.ts'
import type {MeasurementWorkerMessage} from '../types/B01.ts'

let native: NativeBody | undefined, gesture: number | undefined, fitter: ShapeFitter['fitter'] | undefined
self.onmessage = async ({data}: MessageEvent<MeasurementWorkerMessage>) => {
  try {
    if (data.root) {
      const bytes = await readRuntime('epic/form-v1.bin', {root: data.root})
      const body = await readEpic({bytes})
      const shape = createShape(body)
      native = await createNativeBody(body, {shape})
      fitter = shape.fitter
      gesture = undefined
      self.postMessage({ready: true} satisfies MeasurementWorkerResponse)
      return
    }
    const {id, prior, initial, targets, stableFat} = data
    const follow = gesture === id
    let raw, anchor
    if (stableFat) {
      // Changing Fat alone must retain the exact starting body, including
      // any saved solution. A moving tape needs a new anchor for its pins.
      const {27: fat, ...pins} = targets
      const start = data.anchor
        ? native!.evaluate(prior, pins, {initial: data.anchor, solve: false})
        : native!.evaluate(prior, pins)
      const restore = (initial: Float32Array) => native!.evaluate(prior, targets, {initial, solve: false})
      raw = fitter!.adjustFat(start, fat, pins, restore).raw
      anchor = start.raw
    } else {
      raw = native!.evaluate(prior, targets, {follow, initial: follow ? undefined : initial, solve: true}).raw
    }
    gesture = id
    self.postMessage({id, targets, raw, anchor} satisfies MeasurementWorkerResponse, [raw.buffer as ArrayBuffer])
  } catch (error) {
    self.postMessage({error: (error as Error).message} satisfies MeasurementWorkerResponse)
  }
}
