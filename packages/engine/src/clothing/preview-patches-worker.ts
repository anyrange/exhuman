import type {PreviewPatchesRequest} from '../types/workers.ts'
import {buildPatches} from './preview-patches.ts'

self.onmessage = async ({data}: MessageEvent<PreviewPatchesRequest>) => {
  try {
    const patches = await buildPatches(data)
    self.postMessage(
      {patches},
      patches.flatMap(p => p.levels.map(l => l.list.buffer)),
    )
  } catch (error) {
    self.postMessage({error: String(error)})
  }
}
