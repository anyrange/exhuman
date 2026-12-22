import type {Vector3} from 'three'
import type {OrderFibers, PreviewOrder, SpanPlan, XYZ} from '../types/strands.ts'
import type {StrandOrderRequest, StrandOrderResponse} from '../types/workers.ts'

// These views belong to the decoder's full outfit buffer. Transfer only
// the two channels needed for sorting and recycle them with the result.
function copyChannel<T extends Float32Array | Uint8Array>(source: T, spare: T | undefined): T {
  if (spare?.length !== source.length) return source.slice() as T
  spare.set(source)
  return spare
}

// The decoder is one sample ahead. Sort that sample while the playhead
// waits. Never queue jobs or wait for a late result on the render thread.
export function strandLookahead({ids, inner, times}: OrderFibers, guideSamples: number) {
  let worker: Worker | null | undefined,
    failed = false,
    busy = false,
    plan: SpanPlan | null | undefined,
    slots: Uint32Array | null | undefined,
    ticket: XYZ | null | undefined,
    result: StrandOrderResponse | null | undefined
  const stats = {requests: 0, hits: 0, misses: 0}
  function dispose() {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
    }
    worker = plan = slots = ticket = result = null
    busy = false
  }
  function fail(error: {preventDefault?(): void; message?: string}): void {
    error.preventDefault?.()
    console.warn('Sorting playback hair on the main thread.', error.message)
    dispose()
    failed = true
  }
  function request(
    target: SpanPlan,
    axis: XYZ,
    sample: {motion?: Float32Array; contact?: Uint8Array | null},
    directory?: Uint32Array | null,
  ): XYZ | undefined {
    if (busy || failed) return
    try {
      const data: StrandOrderRequest = {
        axis: {x: axis.x, y: axis.y, z: axis.z},
        motion: copyChannel(sample.motion!, result?.motion),
      }
      const transfer = [data.motion.buffer]
      if (!worker) {
        worker = new Worker(new URL('./strand-order-worker.ts', import.meta.url), {
          type: 'module',
          name: 'Strand playback',
        })
        worker.onmessage = ({data}: MessageEvent<StrandOrderResponse>) => {
          busy = false
          result = data
        }
        worker.onerror = worker.onmessageerror = fail
        data.fibers = {ids, inner, times}
        data.guideSamples = guideSamples
      }
      if (target !== plan) data.plan = plan = target
      const next = directory?.length ? directory : null
      if (slots !== next) data.slots = slots = next
      if (sample.contact?.length) {
        data.contact = copyChannel(sample.contact, result?.contact)
        transfer.push(data.contact.buffer)
      }
      if (result) {
        data.words = result.words
        transfer.push(data.words.buffer)
        result = null
      }
      busy = true
      stats.requests++
      worker.postMessage(data, transfer)
      ticket = data.axis
      return ticket
    } catch (error) {
      fail(error as Error)
    }
  }
  function consume(key: XYZ | null | undefined, order: PreviewOrder, direction: Vector3): number | null {
    if (
      !key ||
      key !== ticket ||
      !result ||
      plan !== order.transition.target ||
      order.transition.pending ||
      direction.distanceToSquared(key) >= 1e-16
    ) {
      stats.misses++
      return null
    }
    stats.hits++
    order.direct()
    order.texture.image.data.set(result.words.subarray(0, result.size * 2))
    order.texture.needsUpdate = true
    return result.size
  }
  return {request, consume, dispose, stats}
}
