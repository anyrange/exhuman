import {bakeExposure} from './exposure.ts'
import {clusterLocks} from './cluster.ts'
import {buildFrames} from './frames.ts'
import {buildCards} from './cards.ts'
import {bakeOptics} from './optics.ts'
import {bindSections} from './section-bindings.ts'
import type {LockBake, LockClusters, LockFrames, LockInput, LockRig} from '../../types/hair-locks.ts'

// The editor keeps its brush guide IDs. The two levels here are dense motion
// indices for just this fitted geometry. The same bake feeds preview and export.
export function buildLocks(input: LockInput, progress: (value: number) => void = () => {}): LockBake {
  if (!input.ids.length) throw Error('Cannot build an empty hairstyle')
  const clusters: LockClusters = clusterLocks(input as Parameters<typeof clusterLocks>[0])
  const {groups, parent, parentCount, parentRepresentatives} = clusters
  const fiberLocks = new Uint16Array(input.ids.length)
  for (let i = 0; i < groups.length; i++) for (const id of groups[i]) fiberLocks[id] = i
  progress(0.32)
  const frames: LockFrames = buildFrames(input, clusters)
  const rig: LockRig = {frames, parent, parentCount, parentRepresentatives}
  progress(0.43)
  const optics = bakeOptics(input, clusters, frames)
  progress(0.57)
  const cards = buildCards(input, clusters, frames)
  progress(0.64)
  const exposure = (
    bakeExposure as (i: LockInput, r: LockRig, fl: Uint16Array, p?: (f: number) => void) => LockBake['exposure']
  )(input, rig, fiberLocks, f => progress(0.64 + 0.3 * f))
  // Keep bend candidates conservative. A sleeve may lift into a span that
  // was clear at rest. The moving support map decides whether to bend it.
  // A new contact texture with an identical fitted cut reuses this bake.
  const bindings = (bindSections as (i: LockInput, r: LockRig, fl: Uint16Array) => LockBake['bindings'])(
    input,
    rig,
    fiberLocks,
  )
  return {rig, clusters, cards, optics, fiberLocks, exposure, bindings}
}
