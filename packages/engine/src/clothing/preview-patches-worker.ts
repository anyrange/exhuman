// @ts-nocheck -- phase-1 untyped; remove when typed (batch B24)
import {buildPatches} from './preview-patches.ts'

self.onmessage = async ({data}) => {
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
