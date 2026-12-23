import {encodingsOf, fitWithin, MAX_BYTES, type Encoding} from './pictureSize'

export interface ReadPicture {
  readonly bytes: Uint8Array<ArrayBuffer>
  /** Small enough to keep in memory while the page is open. */
  readonly preview: Blob
}

const PREVIEW_SIDE = 640

const encode = async (image: ImageBitmap, {type, width, height, quality}: Encoding) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('This browser cannot draw pictures.')
  if (type === 'image/jpeg') {
    // JPEG has no transparency, and would show black for it.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      blob => (blob === null ? reject(new Error('This browser cannot write pictures.')) : resolve(blob)),
      type,
      quality,
    ),
  )
}

/**
 * A picture of any kind the browser can open, upright, as a PNG or JPEG that agents take. Writing it
 * anew also leaves out what a camera noted beside it, such as the place.
 */
export const readPicture = async (file: File): Promise<ReadPicture> => {
  const image = await createImageBitmap(file, {imageOrientation: 'from-image'}).catch(() => {
    throw new Error(`${file.name || 'This file'} is not a picture this browser can open. Save it as JPEG or PNG first.`)
  })
  try {
    const preview = await encode(image, {type: 'image/jpeg', quality: 0.85, ...fitWithin(image, PREVIEW_SIDE)})
    for (const way of encodingsOf(file.type, image)) {
      const blob = await encode(image, way)
      if (blob.size <= MAX_BYTES) return {bytes: new Uint8Array(await blob.arrayBuffer()), preview}
    }
    throw new Error(`${file.name || 'This picture'} is too large. Make it smaller first.`)
  } finally {
    image.close()
  }
}
