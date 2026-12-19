import {previewHair} from '../hair-studio/preview.ts'
import type {HairCheckpoint, PreviewInput, PreviewKey, PreviewTrack} from '../types/B12.ts'

// Section workers can finish in any order. Only the small lock state crosses
// a section boundary, after the final body and garment keys are available.
export function streamHair(
  {body, model, groom}: Pick<PreviewInput, 'body' | 'model' | 'groom'>,
  fps: number,
  length: number,
  create = previewHair,
) {
  let advance: ReturnType<typeof create>,
    initial: unknown,
    current: HairCheckpoint | undefined,
    queue: Promise<unknown> = Promise.resolve()
  async function integrate(
    {samples, layouts}: PreviewTrack,
    start: number,
    prior: HairCheckpoint | null | undefined,
    playing?: () => boolean,
  ): Promise<HairCheckpoint> {
    if (prior && prior.index !== start) throw Error('Hair checkpoint does not match the section boundary')
    if (!advance) {
      advance = create(body, model.head, groom!, fps)
      initial = advance.snapshot()
    }
    // Reuse the field workspace. Restore only on seek or lane reorder.
    if (!prior || prior !== current) advance.restore(prior?.state ?? initial)
    function step(i: number, time: number, prime = false) {
      const {positions, joints, id} = samples[i]
      const layers = layouts[id!].meshes.map(({index}, j) => ({index, positions: positions[6 + j]}))
      const frame = {positions: positions[0].subarray(0, body.anchor.length), joints, head: {anchor: positions[1]}}
      if (prime) return advance.prime(frame, layers)
      // @ts-expect-error hair-studio/preview.ts (B14) is untyped: its layer list default infers never[]
      return advance(frame, time, layers)
    }
    // The trailing key belongs to both pages. Integrating it twice injects
    // a spurious stop impulse. A cold seek through an uncached gap instead
    // settles at the requested pose for two keys, without replaying the take.
    if (prior) {
      // @ts-expect-error hair-studio/preview.ts (B14) is untyped: its inferred stepper always has prime
      if (prior !== current && advance.prime) step(0, 0, true)
      samples[0].motion = advance.delta.slice()
      samples[0].support = prior.support
      if (advance.fan) samples[0].fan = advance.fan()
    } else for (let i = Math.max(0, start - 2); i < start; i++) step(0, i / fps)
    let last = performance.now()
    for (let i = prior ? 1 : 0; i < samples.length; i++) {
      samples[i].motion = step(i, Math.min(length, (start + i) / fps))
      samples[i].support = advance.support()
      if (advance.fan) samples[i].fan = advance.fan()
      // The worker is also responsible for scrubbing and decoding the
      // current interval. Let requests run during background prefetch.
      if (i + 1 < samples.length && playing?.() && performance.now() - last > 8) {
        await new Promise(resolve => setTimeout(resolve, 0))
        last = performance.now()
      }
    }
    current = {
      index: start + samples.length - 1,
      anchored: start === 0 || !!prior?.anchored,
      support: samples.at(-1)!.support,
      state: advance.snapshot(),
    }
    return current
  }
  // Never let an unrelated seek overwrite the workspace between two keys.
  return (...args: Parameters<typeof integrate>) =>
    (queue = queue.then(() => integrate(...args))) as Promise<HairCheckpoint>
}

// Separate cold seeks can leave two independent runs meeting in reverse
// playback. Reconcile only their displayed tail. Never change a checkpoint
// or an on-disk motion key. Connected runs share an exact endpoint.
export function joinStreamHair(left: PreviewKey[] | undefined, right: PreviewKey[] | undefined, fps: number): void {
  if (!left || !right || left === right) return
  const end = left.length - 1,
    from = left[end].motion!,
    to = right[0].motion!
  left[end].support = right[0].support
  const fanA = left[end].fan,
    fanB = right[0].fan
  const spread = fanA && fanB && !fanA.every((v, i) => v === fanB[i])
  if (!spread && from.every((v, i) => v === to[i])) return
  const n = Math.min(end, Math.max(2, Math.round(fps * 0.25)))
  for (let i = 1; i < n; i++) {
    const key = left[end - n + i],
      t = i / n,
      w = t * t * (3 - 2 * t)
    const result = key.motion!.slice()
    for (let j = 0; j < result.length; j++) result[j] += (to[j] - from[j]) * w
    key.motion = result
    if (spread) key.fan = key.fan!.map((v, j) => Math.max(0, Math.min(255, Math.round(v + (fanB![j] - fanA![j]) * w))))
  }
  left[end].motion = to
  if (fanB) left[end].fan = fanB
}
