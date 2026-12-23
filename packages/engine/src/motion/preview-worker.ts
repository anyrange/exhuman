import {readRuntime} from '../epic/package-reader.ts'
import tables from '../epic/tables.ts'
import {streamSitting} from './sitting-stream.ts'
import * as versions from 'virtual:dynamic-version'
import {faceReference, refitPreviewFace} from './preview-face.ts'
import {loadPreview, savePreview, previewBodyKey, previewHairKey, faceKey} from './preview-store.ts'
import {fitHairLoop, fitLoopJoin} from '../hair-studio/preview.ts'
import {compactContacts} from '../hair-studio/follower-contact.ts'
import {packLockMotion, unpackLockMotion} from '../hair-studio/locks/codec.ts'
import {hangPatterns} from './preview-cloth.ts'
import {clips} from './clip.ts'
import {routines, routineLength} from './routines.ts'
import {joinSections, previewDecoder} from './preview-decode.ts'
import type {
  FaceReference,
  FrameRequest,
  PreviewInput,
  PreviewLoop,
  PreviewPrepareKeys,
  SectionReply,
} from '../types/motion.ts'

const {default: bakeVersion, bodyVersion = bakeVersion} = versions

async function bake(input: PreviewInput) {
  if (input.take || input.template === 'Sitting') return streamSitting({...input, bakeVersion, bodyVersion})
  // Tabs opened before the toolbar sent a cache policy can still start
  // a new worker. Only reuse frames when the caller explicitly allows it.
  input.rebuild ??= true
  const {template} = input
  const {fps} = clips.Idle
  const stride = 3,
    count = routineLength * fps,
    keys = count / stride
  let rawKey: string | undefined, identity: string | undefined
  try {
    input.bakeVersion = bakeVersion
    input.bodyVersion = bodyVersion
    const routine = [routines[template], fps, stride, keys]
    const bodyKey = await previewBodyKey(input, routine)
    identity = await faceKey(input)
    // Never read or publish under a partial identity if hashing failed.
    rawKey = bodyKey
  } catch (error) {
    console.warn('Dynamic preview fingerprint failed', error)
  }
  // A new haircut can be requested while its predecessor is still baking.
  // Serialize publication for the same body so the next worker can reuse
  // the first worker's body. Terminating a worker releases its lock.
  const run = () => prepare(input, {rawKey, identity, fps, count, stride, keys})
  if (rawKey && navigator.locks?.request) return navigator.locks.request('exhuman.dynamic.' + rawKey, run)
  return run()
}

async function prepare(input: PreviewInput, {rawKey, identity, fps, count, stride, keys}: PreviewPrepareKeys) {
  const {body, groom} = input
  let loop: PreviewLoop | undefined, key: string | undefined, trackKey: string | undefined
  async function identify(next: string | undefined) {
    if (!next) {
      key = trackKey = undefined
      return
    }
    if (next === key) return
    try {
      trackKey = await previewHairKey(input, next)
      key = next
    } catch (error) {
      key = undefined
      console.warn('Dynamic hair fingerprint failed', error)
    }
  }
  await identify(rawKey)
  if (key && !input.rebuild) {
    try {
      loop = await loadPreview(key, keys, trackKey)
    } catch (error) {
      console.warn('Dynamic preview read failed', error)
    }
  }
  const bodyCached = !!loop
  if (!loop) loop = await bakeBody(input, fps, stride, keys, identity)
  const {samples, layouts, face, restored = false} = loop
  let published = restored && loop.generation
  const prior = new WeakMap<object, FaceReference>()
  let update = bodyCached && face.key !== identity ? refitPreviewFace(input, face, prior) : null
  if (!restored) {
    let packets: Int16Array[] | undefined
    if (groom) {
      // A previously saved body may have another facial identity. Use the
      // correct fitted skull for hair, keeping the stored body untouched.
      if (update) samples.forEach(update)
      const start = bodyCached ? 0 : 78
      self.postMessage({progress: start, device: 'hair'})
      await fitHairLoop(input, samples, layouts, fps / stride, (fraction: number) => {
        self.postMessage({progress: start + Math.floor((99 - start) * fraction), device: 'hair'})
      })
      if (!groom.rig) await fitLoopJoin(input, samples, layouts, stride)
      else {
        // Decode once even on a cold bake. The playhead and game clip must
        // see the same positions on first play, reload, and a warm restart.
        packets = samples.map(sample => {
          const packet = packLockMotion(sample.motion!, groom.rig as Parameters<typeof packLockMotion>[1])
          unpackLockMotion(packet, sample.motion)
          return packet
        })
      }
    }
    if (!key) self.postMessage({uncached: true})
    else {
      self.postMessage({progress: 99, saving: true})
      try {
        published = await savePreview(key, loop, trackKey, packets)
      } catch (error) {
        console.warn('Dynamic preview storage failed', error)
        self.postMessage({uncached: true})
      }
    }
  }
  const stats = loop.stats && {
    ...loop.stats,
    bodyCached,
    hairCached: !!groom && restored,
    cached: bodyCached || loop.stats.cached,
  }
  const hairKey = groom && (groom.rig ? groom.lockKey : 'strands')
  const gameClip =
    published && groom?.rig
      ? {key, trackKey, keys, generation: published, hairKey, fps, stride, bakeVersion, bodyVersion}
      : null
  // Compact the standard strand path only after publishing its canonical
  // sparse corrections. The decoder reuses this index for the whole loop.
  const contactSlots =
    groom?.fibers && !groom.rig
      ? compactContacts(samples as Parameters<typeof compactContacts>[0], groom.fibers.out.length / 3)
      : undefined
  const decode = previewDecoder(
    {anchor: body.anchor, triangles: body.triangles},
    samples,
    layouts,
    stride,
    undefined,
    0,
    input.items,
  )
  self.postMessage(
    {
      ready: true,
      restored,
      bodyCached,
      stats,
      count,
      fps,
      length: routineLength,
      layouts,
      hairKey,
      contactSlots,
      gameClip,
    },
    contactSlots ? [contactSlots.buffer] : [],
  )
  return (data: FrameRequest) => {
    if (data.face) {
      update = refitPreviewFace({...input, ...data.face}, face, prior)
      return
    }
    if (update) {
      const i = Math.floor(data.index / stride)
      update(samples[i])
      update(samples[(i + 1) % samples.length])
    }
    return decode(data)
  }
}

async function bakeBody(
  input: PreviewInput,
  fps: number,
  stride: number,
  keys: number,
  identity: string | undefined,
): Promise<PreviewLoop> {
  const {body, template, base} = input
  self.postMessage({progress: 0})
  const parts = Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 4) / 2)))
  const overlap = 3,
    warm = 3
  const tracks: Record<string, ArrayBuffer> = {}
  tracks.Idle = (await readRuntime('motion/Idle.fmo', {root: base})).buffer
  const workers: Worker[] = []
  const share = input.groom ? 78 : 99
  let done = 0
  function section(i: number) {
    return new Promise<SectionReply>((resolve, reject) => {
      const worker = new Worker(new URL('./section-worker.ts', import.meta.url), {
        type: 'module',
        name: 'Motion section ' + (i + 1),
      })
      workers.push(worker)
      worker.onerror = e => reject(Error(e.message || 'Motion section failed'))
      worker.onmessageerror = () => reject(Error('Could not read motion section'))
      worker.onmessage = ({data}: MessageEvent<SectionReply>) => {
        if (data.error) {
          reject(Error(data.error))
          return
        }
        if (data.step) {
          self.postMessage({progress: Math.floor((share * ++done) / (keys + parts * (warm + overlap)))})
          return
        }
        worker.terminate()
        resolve(data)
      }
      worker.postMessage({
        ...input,
        groom: undefined,
        tables,
        tracks,
        overlap,
        warm,
        fps: fps / stride,
        start: Math.floor((i * keys) / parts),
        end: Math.floor(((i + 1) * keys) / parts),
      })
    })
  }
  try {
    const sections = await Promise.all(Array.from({length: parts}, (_, i) => section(i)))
    const {samples, layouts} = joinSections(sections, overlap)
    hangPatterns(input, samples, layouts)
    return {samples, layouts, stats: undefined, face: {key: identity, ...faceReference(input.model, body)}}
  } finally {
    for (const worker of workers) worker.terminate()
  }
}

let decoder: ReturnType<typeof bake> | undefined
self.onmessage = async ({data}: MessageEvent<PreviewInput | FrameRequest>) => {
  try {
    // A request for frame zero can arrive between posting ready and the
    // Web Lock release. Queue it on this bake rather than starting another.
    if (!decoder) {
      decoder = bake(data as PreviewInput)
      await decoder
      return
    }
    const decode = await decoder,
      frame = decode(data as FrameRequest)
    if (frame) self.postMessage(frame, [frame.buffer])
  } catch (e) {
    self.postMessage({
      error: (e as Error).message || 'Dynamic preview stopped',
      name: (e as Error).name,
      stack: (e as Error).stack,
    })
  }
}
