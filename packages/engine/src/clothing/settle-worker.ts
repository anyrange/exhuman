import {settleCloth} from './settle.ts'
import {settleRequest, type SettleRequest} from './settle-garment.ts'

self.onmessage = ({data}: MessageEvent<SettleRequest>) => {
  try {
    const {positions, stats} = settleCloth({
      ...settleRequest(data),
      progress: value => self.postMessage({progress: value}),
    })
    self.postMessage({positions, stats}, [positions.buffer])
  } catch (cause) {
    self.postMessage({error: cause instanceof Error ? cause.message : String(cause)})
  }
}
