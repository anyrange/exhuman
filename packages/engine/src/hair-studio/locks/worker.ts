import {validExposure, validBindings} from './view-bins.ts'
import {bakeStorage, loadLocks, saveLocks} from './cache.ts'
import type {LockWorkerRequest} from '../../types/workers.ts'
import type {LockBake, LockInput} from '../../types/B15.ts'

async function prepare({input, key, rebuild}: LockWorkerRequest): Promise<void> {
  const progress = (value: number) => self.postMessage({progress: value})
  let bake: LockBake | undefined, storageError: string | undefined
  if (!rebuild) {
    try {
      const row = await loadLocks(key)
      if (
        row?.fiberLocks?.length === input.ids.length &&
        row.rig?.frames &&
        row.clusters?.groups &&
        row.cards?.atlas?.coverage &&
        row.optics?.visibility &&
        row.optics?.sheen &&
        validBindings(row.bindings, input.ids.length) &&
        validExposure(row.exposure, input.ids.length)
      )
        bake = row
    } catch (e) {
      storageError = (e as Error).message || (e as Error).name
    }
  }
  const cached = !!bake
  if (!cached) {
    progress(0.06)
    const {buildLocks} = await import('./build.ts')
    bake = buildLocks(input as unknown as LockInput, progress)
  }
  const {buffers, bytes} = bakeStorage(bake)
  if (!cached) {
    try {
      await saveLocks(key, bake!, bytes)
      storageError = undefined
    } catch (e) {
      storageError = (e as Error).message || (e as Error).name
    }
  }
  self.postMessage({bake: {...bake!, key, cached, bytes, storageError}}, buffers)
}

self.onmessage = ({data}: MessageEvent<LockWorkerRequest>) =>
  prepare(data).catch(e => {
    self.postMessage({error: (e as Error).message || 'Hair lock generation failed'})
  })
