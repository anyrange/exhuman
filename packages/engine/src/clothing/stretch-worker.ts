import type {StretchMessage} from '../types/wardrobe.ts'
import {refitStretch} from './stretch-fit.ts'

self.onmessage = ({data: {body, ref, item}}: MessageEvent<StretchMessage>) => {
  const result = refitStretch(body, ref, item)
  self.postMessage(
    result,
    Object.values(result).map(a => a!.buffer),
  )
}
