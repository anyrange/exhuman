// Share one array sampler between chest and garment maps.
import * as T from 'three'
import type {CustomLayerSet, CustomLayerSlot, CustomLayerUniforms, CustomLayers, LayerImage} from '../types/skin.ts'
export const chestKeys = ['BaseColor', 'Normal', 'Cavity']
export const fabricKeys = ['BaseColor', 'Normal', 'Mask']
export const layerSlots = [
  ...chestKeys.map(k => 'mapChest' + k),
  ...fabricKeys.map(k => 'mapBodyUnderwear' + k),
  ...fabricKeys.slice(0, 2).map(k => 'mapChestUnderwear' + k),
]
export function buildLayers(items: Record<string, LayerImage>, maxSize: number): CustomLayers {
  const layers = layerSlots.filter(id => items[id])
  if (!layers.length) return {}
  const depth = layers.length
  const size = Math.min(maxSize, 2048, Math.max(...layers.map(k => Math.max(items[k].width, items[k].height))))
  const pixels = new Uint8Array(size * size * 4 * depth),
    indices: Record<string, number> = {}
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d', {alpha: false, willReadFrequently: true})!
  g.imageSmoothingQuality = 'high'
  for (const [i, k] of layers.entries()) {
    indices[k] = i
    g.clearRect(0, 0, size, size)
    g.drawImage(items[k], 0, 0, size, size)
    pixels.set(g.getImageData(0, 0, size, size).data, i * size * size * 4)
  }
  canvas.width = canvas.height = 1
  const map = new T.DataArrayTexture(pixels, size, size, depth)
  map.name = 'Chest and garment maps'
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return {map, indices, size}
}
export function createLayers(): CustomLayerSet {
  const uniforms: CustomLayerUniforms = {
    customLayers: {value: null},
    customChest: {value: new T.Vector3(-1, -1, -1)},
    customKnit: {value: new T.Vector3(-1, -1, -1)},
    customCollar: {value: new T.Vector2(-1, -1)},
    customBlend: {value: 0},
  }
  let current: CustomLayers = {}
  function use(next: CustomLayers = {}) {
    if (current.map !== next.map) current.map?.dispose()
    current = next
    uniforms.customLayers.value = current.map ?? null
    const ids = layerSlots.map(k => current.indices?.[k] ?? -1)
    for (const [i, k] of ['customChest', 'customKnit', 'customCollar'].entries())
      uniforms[k as CustomLayerSlot].value.fromArray(ids, i * 3)
  }
  function update(strength: number) {
    uniforms.customBlend.value = current.map ? strength : 0
  }
  return {uniforms, use, update}
}

export const layerGLSL = `
uniform highp sampler2DArray customLayers;
uniform vec3 customChest,customKnit;
uniform vec2 customCollar;
uniform float customBlend;
vec3 layerRGB(vec2 st,vec2 dx,vec2 dy,float layer){
  return textureGrad(customLayers,vec3(st,layer),dx,dy).rgb;
}
vec3 layerN(vec3 n){
  vec3 t=n*2.-1.;
  return normalize(vec3(t.x,t.y*customGreen,max(.001,t.z)));
}
void customDetail(inout vec3 color,inout float cavity,inout CustomChannels c){
  if(customBlend<=0.)return;
  vec2 st=vec2(vTileUV.x*2.,1.-vTileUV.y);
  vec2 dx=dFdx(st),dy=dFdy(st);
  if(st.x>=1.)return;
  float chest=customBlend*clamp((st.y/.985-.9)*10.,0.,1.);
  if(chest>0.){
    if(customChest.x>=0.)color=mix(color,sRGBTransferEOTF(vec4(layerRGB(st,dx,dy,customChest.x),1.)).rgb,chest);
    if(customChest.y>=0.){
      c.ts=normalize(mix(c.ts,layerN(layerRGB(st,dx,dy,customChest.y)),chest));
      c.normalAmount=mix(c.normalAmount,1.,chest);
    }
    if(customChest.z>=0.)cavity=mix(cavity,layerRGB(st,dx,dy,customChest.z).r,chest);
  }
}
// Underlayer maps can modulate the garment and its relief. The fitted panel's
// silhouette and opacity are independent of the imported mask.
void customFabric(inout vec3 cloth,inout CustomChannels c,float suit){
  if(customBlend<=0.)return;
  vec2 st=vec2(vTileUV.x*2.,1.-vTileUV.y);
  vec2 dx=dFdx(st),dy=dFdy(st);
  bool face=st.x<1.;
  vec2 ids=face?customCollar:customKnit.xy;
  float k=customBlend;
  if(face)k*=clamp((st.y/.985-.9)*10.,0.,1.);
  else {
    st.x-=1.;
    if(customKnit.z>=0.)k*=layerRGB(st,dx,dy,customKnit.z).r;
  }
  if(suit*k<=0.)return;
  if(ids.x>=0.)cloth=mix(cloth,sRGBTransferEOTF(vec4(layerRGB(st,dx,dy,ids.x),1.)).rgb,k);
  if(ids.y>=0.){
    c.clothDirection=layerN(layerRGB(st,dx,dy,ids.y));
    c.clothNormal=k;
  }
}
`
