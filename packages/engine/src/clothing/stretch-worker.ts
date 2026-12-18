// @ts-nocheck -- phase-1 untyped; remove when typed (batch B24)
import {refitStretch} from './stretch-fit.ts'

self.onmessage = ({data: {body, ref, item}}) => {
  const result = refitStretch(body, ref, item)
  self.postMessage(
    result,
    Object.values(result).map(a => a.buffer),
  )
}
