// Pictures for the scripted agents: what the person gave on the left, the synthetic figure on the right.
import type {EncodedImage} from '@exhuman/contracts'

const canDraw = () => typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined'

const bitmapOf = (bytes: Uint8Array) => createImageBitmap(new Blob([new Uint8Array(bytes)]))

/** Side by side at one height. Without a canvas (tests) it is the render alone. */
export const besides = async (reference: Uint8Array | undefined, renders: ReadonlyArray<EncodedImage>) => {
  const [first] = renders
  if (!canDraw() || first === undefined) return first?.bytes ?? new Uint8Array()
  const images = await Promise.all(renders.map(({bytes}) => bitmapOf(bytes)))
  const given = reference === undefined ? undefined : await bitmapOf(reference).catch(() => undefined)
  const all = given === undefined ? images : [given, ...images]
  const {height} = first
  const widths = all.map(image => Math.round((image.width / image.height) * height))
  const canvas = new OffscreenCanvas(
    widths.reduce((sum, width) => sum + width, 0),
    height,
  )
  const context = canvas.getContext('2d')
  let x = 0
  for (const [index, image] of all.entries()) {
    const width = widths[index] ?? 0
    context?.drawImage(image, x, 0, width, height)
    x += width
    image.close()
  }
  return new Uint8Array(await (await canvas.convertToBlob({type: 'image/png'})).arrayBuffer())
}
