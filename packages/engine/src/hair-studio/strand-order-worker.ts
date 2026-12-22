import {previewOrder} from './strand-preview-order.ts'
import type {PreviewOrder, StrandOrderMessage} from '../types/strands.ts'

let order: PreviewOrder, slots: Uint32Array | null | undefined
self.onmessage = ({data}: MessageEvent<StrandOrderMessage>) => {
  if (data.fibers) order = previewOrder(data.fibers, data.guideSamples!)
  if (data.plan) order.transition.advance(data.plan, 0, 0)
  if (data.slots !== undefined) slots = data.slots
  const words = data.words ?? order.texture.image.data
  const {motion, contact} = data
  const size = order.sort(data.axis, motion, contact, slots, words)
  const transfer = [words.buffer, motion.buffer]
  if (contact) transfer.push(contact.buffer)
  self.postMessage({size, words, motion, contact}, transfer)
}
