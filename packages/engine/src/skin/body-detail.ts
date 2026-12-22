import {readBodyTile} from '../epic/package-reader.ts'
import * as T from 'three'
import type {IUniform} from 'three'
import type {BodyDetail, BodyDetailEntry, BodyTextureSlot} from '../types/skin.ts'

// Share the private 2K body tile between the character and comparisons.
// Keep the procedural material usable on installations without the skin pack.
const tiles = new Map<number, BodyDetailEntry>()
async function load(index: number): Promise<T.DataTexture> {
  const pixels = await readBodyTile(index)
  if (pixels.length !== 2048 * 2048 * 4) throw Error('Invalid body detail map')
  const texture = new T.DataTexture(pixels, 2048, 2048, T.RGBAFormat)
  texture.name = 'Body normal and cavity · 1002 · ' + index
  texture.generateMipmaps = true
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}
export async function acquireBodyDetail(index = 2): Promise<BodyDetail | null> {
  if (!Number.isInteger(index) || index < 0 || index > 8) throw Error('Invalid body texture index')
  let entry = tiles.get(index)
  if (!entry) {
    entry = {
      owners: 0,
      pending: load(index).catch(error => {
        tiles.delete(index)
        console.warn(error.message)
        return null
      }),
    }
    tiles.set(index, entry)
  }
  const texture = await entry.pending
  if (!texture) return null
  entry.owners++
  let released = false
  return {
    texture,
    index,
    release() {
      if (released) return
      released = true
      if (--entry.owners === 0) {
        tiles.delete(index)
        texture.dispose()
      }
    },
  }
}

// Keep the previous tile visible until the new one is ready. A rapid
// selection change or closing the viewport must never publish a stale map.
export function bodyTextureSlot(
  initial: BodyDetail,
  uniform: IUniform<T.Texture | null>,
  notify: (message: string) => void,
): BodyTextureSlot {
  let current: BodyDetail | null = initial,
    requested = initial.index,
    version = 0
  return {
    async select(index: number) {
      if (!current || index === requested) return
      requested = index
      const ticket = ++version
      if (current.index === index) {
        notify('')
        return
      }
      notify('Loading body texture ' + index + '…')
      const next = await acquireBodyDetail(index)
      if (version !== ticket) {
        next?.release()
        return
      }
      if (!next) {
        notify('Body texture ' + index + ' unavailable. Showing ' + current.index + '.')
        return
      }
      uniform.value = next.texture
      current.release()
      current = next
      notify('')
    },
    dispose() {
      version++
      current?.release()
      current = null
    },
  }
}

export const bodyDetailGLSL = `
#ifdef STUDIO_PREVIEW
uniform sampler2D bodyDetailMap;
uniform float bodyDefinition;
// UV tile 1002 uses the original body layout, independently of the face.
// Filter out the fine grain under the opaque fitting layer. Its broad
// contours can still catch light without changing the fabric or opacity.
void bodyRelief(vec3 p,float suit,float stocking,inout CustomChannels mapped,inout float cavity){
  vec2 uv=vec2(2.*vTileUV.x-1.,1.-vTileUV.y);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  float amount=bodyDefinition*(1.-stocking)*(1.-smoothstep(1.31,1.346,p.y));
  float panel=smoothstep(.925,.985,p.y)*(1.-smoothstep(1.16,1.21,p.y));
  amount*=mix(1.,panel,suit);
  if(amount<=0.||uv.x<0.)return;
  float lod=.5*log2(max(1.,max(dot(dx,dx),dot(dy,dy))*2048.*2048.));
  vec4 broad=textureLod(bodyDetailMap,uv,max(2.3,lod));
  vec4 detail=textureGrad(bodyDetailMap,uv,dx,dy);
  vec2 slope=(broad.xy*2.-1.)/max(.4,broad.z*2.-1.);
  vec2 fine=(detail.xy*2.-1.)/max(.4,detail.z*2.-1.)-slope;
  // Increase the larger forms without magnifying pores at high strength.
  mapped.bodySlope.xy=amount*slope;
  mapped.bodySlope.zw=min(amount,1.)*(1.-suit)*fine;
  cavity*=1.-min(.72,amount*mix(detail.a,broad.a,suit))*(1.-customBody.w);
}
#endif
`
