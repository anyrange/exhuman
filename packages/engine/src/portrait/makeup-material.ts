import * as T from 'three'
import {gunzipSync} from 'fflate'
import {
  makeupAsset,
  maskName,
  maskList,
  makeupGroups,
  makeupTypes,
  makeupFor,
  hasMakeup,
  shiftFoundation,
} from './makeup.ts'
import type {Makeup, MakeupLook, MakeupMask, MakeupUniforms} from '../types/portrait.ts'

const pending = new Map<string, Promise<void>>(),
  loaded = new Map<string, MakeupMask>()
function layout(id: string): [size: number, channels: number] {
  if (id === 'Foundation') return [1024, 2]
  if (makeupTypes.Blush.includes(id)) return [4096, 1]
  if (makeupTypes.Eyes.includes(id)) return [2048, 2]
  if (makeupTypes.Lips.includes(id)) return [2048, 1]
  throw Error('Unknown makeup layer.')
}
export async function decodeMask(id: string, encoded: Uint8Array<ArrayBuffer>): Promise<MakeupMask> {
  const [size, channels] = layout(id),
    stride = size * channels
  const data =
    typeof DecompressionStream === 'function'
      ? new Uint8Array(
          await new Response(new Blob([encoded]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
        )
      : gunzipSync(encoded)
  if (data.length !== stride * size) throw Error('Damaged makeup mask · ' + id)
  for (let k = stride; k < data.length; k++) data[k] += data[k - stride]
  return {data, size, channels}
}
function prepareMask(id: string): Promise<void> | undefined {
  if (loaded.has(id)) return
  if (!pending.has(id)) {
    const load = async () => {
      const response = await fetch(makeupAsset(id + '.bin'))
      if (!response.ok) throw Error('Missing makeup mask · ' + id)
      loaded.set(id, await decodeMask(id, new Uint8Array(await response.arrayBuffer())))
    }
    pending.set(
      id,
      load().finally(() => pending.delete(id)),
    )
  }
  return pending.get(id)
}
export const prepareMakeup = (m: Makeup | null | undefined): Promise<(void | undefined)[]> =>
  Promise.all(maskList(m).map(async id => prepareMask(id)))
export const masksReady = (m: Makeup | null | undefined): boolean => maskList(m).every(id => loaded.has(id))

function texture(id: string): T.DataTexture {
  const {data, size, channels} = loaded.get(id)!
  const t = new T.DataTexture(data, size, size, channels === 2 ? T.RGFormat : T.RedFormat)
  t.name = 'Makeup · ' + id
  t.generateMipmaps = true
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
/** Whether the shader needs `PAINT_LEFT_EYE`. Code for a rare look may not change how the common skin compiles. */
export const paintsLeftEye = (look: MakeupLook): boolean => {
  const eyes = look.shade === 'studio' ? look.creatorMakeup?.Eyes : undefined
  return !!eyes && eyes.Type !== 'None' && !!(eyes.LeftPrimaryColor ?? eyes.LeftSecondaryColor)
}
export function makeupMaterial(): {
  uniforms: MakeupUniforms
  dispose(): void
  update(look: MakeupLook): void
  readonly enabled: boolean
} {
  const uniforms: MakeupUniforms = {
    makeupOn: {value: false},
    paintShape: {value: new T.Vector2()},
    paintFlags: {value: new T.Vector4()},
    paintOpacity: {value: new T.Vector4()},
    paintFinish: {value: new T.Vector4()},
    paintExtra: {value: new T.Vector3()},
  }
  const active: Record<string, string | null> = {}
  for (const key of ['Base', 'Conceal', 'Cheek', 'Primary', 'Secondary', 'LeftPrimary', 'LeftSecondary', 'Lip'])
    uniforms['paint' + key] = {value: new T.Color()}
  for (const group of makeupGroups) uniforms['paint' + group + 'Mask'] = {value: null}
  function dispose(): void {
    for (const group of makeupGroups) {
      const slot = uniforms['paint' + group + 'Mask']
      slot.value?.dispose()
      slot.value = null
      active[group] = null
    }
  }
  function update(look: MakeupLook): void {
    const m = look.creatorMakeup
    const use = look.shade === 'studio' && hasMakeup(m)
    uniforms.makeupOn.value = use
    if (!use) {
      if (!m || !hasMakeup(m)) dispose()
      return
    }
    if (!masksReady(m)) throw Error('Prepare makeup textures before showing this appearance.')
    const {Foundation: f, Blush: b, Eyes: e, Lips: l} = makeupFor(look)
    for (const [i, g] of makeupGroups.entries()) {
      const id = maskName(g, m![g])
      uniforms.paintFlags.value.setComponent(i, id ? 1 : 0)
      if (id === active[g]) continue
      const slot = uniforms['paint' + g + 'Mask']
      slot.value?.dispose()
      slot.value = id ? texture(id) : null
      active[g] = id
    }
    const color = (key: string, v: number[]) => uniforms['paint' + key].value.fromArray(v)
    color('Base', f.Color)
    color('Conceal', shiftFoundation(f.Color, 0, 0, 0.17))
    color('Cheek', b.Color)
    color('Primary', e.PrimaryColor)
    color('Secondary', e.SecondaryColor)
    color('LeftPrimary', e.LeftPrimaryColor ?? e.PrimaryColor)
    color('LeftSecondary', e.LeftSecondaryColor ?? e.SecondaryColor)
    color('Lip', l.Color)
    uniforms.paintShape.value.set(e.Edge ?? 0.5, e.SecondaryStrength ?? 1)
    uniforms.paintOpacity.value.set(f.Intensity, e.Opacity, b.Intensity, l.Opacity)
    uniforms.paintFinish.value.set(f.Roughness, e.Roughness, b.Roughness, l.Roughness)
    uniforms.paintExtra.value.set(f.Concealer, e.Metalness, l.Metalness)
  }
  return {
    uniforms,
    dispose,
    update,
    get enabled() {
      return uniforms.makeupOn.value
    },
  }
}

// MF_skin_makeup uses the red and green channels independently for eyes
// and foundation. G8 is replicated into all RGB channels by the sampler.
// This material reads .r from the native single-channel WebGL textures.
export const makeupGLSL = `
uniform bool makeupOn;
uniform vec2 paintShape;
uniform sampler2D paintFoundationMask,paintEyesMask,paintBlushMask,paintLipsMask;
uniform vec4 paintFlags,paintOpacity,paintFinish;
uniform vec3 paintExtra,paintBase,paintConceal,paintCheek,paintPrimary,paintSecondary,paintLip;
#ifdef PAINT_LEFT_EYE
uniform vec3 paintLeftPrimary,paintLeftSecondary;
#endif
struct MakeupSample {float metal;float coverage;float specular;float fuzz;};
MakeupSample applyMakeup(inout vec3 base,inout float rough,float cavity){
  MakeupSample s=MakeupSample(0.,0.,.5,1.);
  if(!makeupOn)return s;
  vec2 st=vec2(vTileUV.x*2.,1.-vTileUV.y);
  vec4 m=paintFlags*paintOpacity*(1.-step(.5,vTileUV.x));
  vec2 foundation=texture2D(paintFoundationMask,st).rg*vec2(m.x,paintExtra.x*paintFlags.x*(1.-step(.5,vTileUV.x)));
  float cheek=texture2D(paintBlushMask,st).r*m.z;
  vec2 eyes=texture2D(paintEyesMask,st).rg;
  eyes=pow(eyes,vec2(exp2((paintShape.x-.5)*2.6)))*m.y;
  eyes.y*=paintShape.y;
  float lip=texture2D(paintLipsMask,st).r*m.w;
  s.coverage=clamp(dot(foundation+eyes,vec2(1.))+cheek+lip,0.,1.);
  if(s.coverage<=0.)return s;
  base=mix(base,paintBase,foundation.x);
  base=mix(base,paintConceal,foundation.y);
  base=mix(base,paintCheek,cheek);
  #ifdef PAINT_LEFT_EYE
  bool leftEye=st.x>.5;
  base=mix(base,leftEye?paintLeftPrimary:paintPrimary,eyes.x);
  base=mix(base,leftEye?paintLeftSecondary:paintSecondary,eyes.y);
  #else
  base=mix(base,paintPrimary,eyes.x);
  base=mix(base,paintSecondary,eyes.y);
  #endif
  base=mix(base,paintLip,lip);
  float r=mix(rough,paintFinish.x,foundation.x);
  r=mix(r,.6,foundation.y);
  r=mix(r,paintFinish.z,cheek);
  r=mix(r,paintFinish.y,eyes.x);
  r=mix(r,paintFinish.y,eyes.y);
  // The browser has a single cavity channel. Preserve its concavity
  // response while the native multi-channel micro-cavity is unavailable.
  r=mix(r,.8*r,1.-cavity);
  r=mix(r,paintFinish.w,lip);
  rough=mix(rough,clamp(r,.2,.8),s.coverage);
  s.metal=mix(mix(0.,paintExtra.y,eyes.x),paintExtra.y,eyes.y);
  s.metal=mix(s.metal,paintExtra.z,lip);
  s.fuzz=(1.-foundation.x)*(1.-foundation.y)*(1.-cheek)*(1.-eyes.x)*(1.-eyes.y)*(1.-lip);
  s.specular=mix(.5,min(.5,mix(.8*cavity,.8,lip)),s.coverage);
  return s;
}`
