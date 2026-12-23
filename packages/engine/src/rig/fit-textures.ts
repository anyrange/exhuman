// Textures of a game export that come from installed files keep their size in the studio. Bring
// them down to the size that was asked for, without touching the live materials.
import * as T from 'three'

type Picture = CanvasImageSource & {width: number; height: number}

export const drawable = (image: unknown): image is Picture =>
  [globalThis.HTMLImageElement, globalThis.HTMLCanvasElement, globalThis.ImageBitmap, globalThis.OffscreenCanvas].some(
    kind => kind && image instanceof kind,
  )

/** What a canvas can draw of a texture: its image, or the bytes of a baked one. */
function picture(texture: T.Texture): Picture | undefined {
  const image: unknown = texture.image
  if (drawable(image)) return image
  if (!(texture instanceof T.DataTexture) || texture.format !== T.RGBAFormat) return undefined
  const {data, width, height} = texture.image
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  return canvas
}

/**
 * Swap materials whose textures are taller than `resolution` for copies with smaller ones. The
 * skin atlas is twice as wide as it is high, so the height is what counts.
 */
export function fitTextures(out: T.Object3D, resolution: number): {dispose(): void} {
  const textures = new Map<T.Texture, T.Texture>(),
    materials = new Map<T.Material, T.Material>()
  const smaller = (texture: T.Texture): T.Texture | undefined => {
    const size = texture.image as {height?: number} | null
    if (!size?.height || size.height <= resolution) return undefined
    const image = picture(texture)
    if (!image) return undefined
    let fitted = textures.get(texture)
    if (!fitted) {
      const canvas = document.createElement('canvas')
      canvas.height = resolution
      canvas.width = Math.max(1, Math.round((image.width * resolution) / image.height))
      const context = canvas.getContext('2d')!
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      fitted = new T.Texture().copy(texture)
      // Copies share their source, so a new image needs a source of its own.
      fitted.source = new T.Source(canvas)
      textures.set(texture, fitted)
    }
    return fitted
  }
  const fit = (material: T.Material): T.Material => {
    const done = materials.get(material)
    if (done) return done
    const swaps = Object.entries(material).flatMap(([slot, value]) => {
      const texture = value instanceof T.Texture ? smaller(value) : undefined
      return texture ? [[slot, texture] as const] : []
    })
    const fitted = swaps.length ? Object.assign(material.clone(), Object.fromEntries(swaps)) : material
    materials.set(material, fitted)
    return fitted
  }
  out.traverse(object => {
    const mesh = object as T.Mesh
    if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fit) : fit(mesh.material)
  })
  return {
    dispose() {
      for (const texture of textures.values()) texture.dispose()
      for (const [material, fitted] of materials) if (fitted !== material) fitted.dispose()
    },
  }
}
