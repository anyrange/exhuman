import {mapSize, unpackFaceMap} from './face-map.ts'
import * as T from 'three'
import {bodyPatchMap, bodyPatchGLSL} from './body-variation.ts'
import {microGLSL} from './micro.ts'
import {libraryGLSL} from './library.ts'
import {diffusionMap} from './diffusion.ts'
import {spectralGain} from './spectrum.ts'
import {readSkin, skinControls} from './parameters.ts'
import {agedSkin, detailGLSL, detailUniforms} from './detail.ts'
import {drawPhoto, firstPhotoLayer, hasPhoto, photoGLSL, photoLayers, unpackPhoto} from './photo-map.ts'
import {fetchRuntime} from '../epic/package-reader.ts'
import type {ComplexionSlice, SkinMaterial, SkinSettings, SkinUniforms, SkinVectorUniform} from '../types/skin.ts'
import type {Look} from '../types/state.ts'

export async function opticsAttribute(n: number): Promise<T.BufferAttribute> {
  const res = await fetchRuntime('studio/epic.skin')
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (!res.ok || bytes.length !== n * 2) throw Error('Skin optics data does not match the mesh')
  const data = new Float32Array(n * 2)
  for (let i = 0; i < data.length; i += 2) {
    data[i] = bytes[i] / 510
    data[i + 1] = (bytes[i + 1] * 32) / 255
  }
  return new T.BufferAttribute(data, 2)
}
export function skinMaterial(complexion: ComplexionSlice): SkinMaterial {
  const lut = diffusionMap(),
    color = new T.Color()
  const map = complexion.uniforms.dermis.value
  let stamp: string | null | undefined,
    worn: string | undefined,
    patchesLoaded = false
  const detail = detailUniforms()
  const own = {value: new T.Vector4()}
  const uniforms = {skinDiffusion: {value: lut}, skinOwn: own, ...detail.uniforms} as unknown as SkinUniforms
  for (const key of [
    'Photo',
    'Coverage',
    'Surface',
    'Gain',
    'Spread',
    'Back',
    'Oil',
    'Light',
    'Relief',
    'Pattern',
    'Region',
    'Specks',
    'Patches',
  ]) {
    uniforms[('skin' + key) as SkinVectorUniform] = {value: new T.Vector4()}
  }
  function update(look: Look): SkinSettings {
    const s = agedSkin(look, readSkin(look), skinControls)
    detail.update(look)
    if (!patchesLoaded && (s.skinPatchTone || s.skinPatchFlush)) {
      map.image.data.set(bodyPatchMap(), 8 * mapSize * mapSize)
      patchesLoaded = true
      map.needsUpdate = true
    }
    uniforms.skinPatches.value.set(
      s.skinPatchTone * 0.01,
      s.skinPatchFlush * 0.01,
      1000 / s.skinPatchSize,
      s.skinPatchSeed,
    )
    if (stamp !== look.faceMap) {
      if (look.faceMap) {
        const bytes = unpackFaceMap(look.faceMap),
          data = map.image.data
        for (let i = 0, j = 4 * mapSize * mapSize; i < bytes.length; i += 3, j += 4) {
          data[j] = bytes[i]
          data[j + 1] = bytes[i + 1]
          data[j + 2] = bytes[i + 2]
        }
        map.needsUpdate = true
      }
      stamp = look.faceMap
    }
    const strength = hasPhoto(look) ? look.photoSkin!.strength * 0.01 : 0
    color.set(look.skin)
    own.value.set(color.r, color.g, color.b, strength)
    if (strength && worn !== look.photoSkin!.map) {
      const planes = unpackPhoto(look.photoSkin!.map)
      if (map.image.depth < firstPhotoLayer + photoLayers) {
        // Storage on the graphics card has a fixed size, so the larger texture is a new one there.
        const {width, height, data} = map.image
        const larger = new Uint8Array(4 * width * height * (firstPhotoLayer + photoLayers))
        larger.set(data)
        map.dispose()
        map.image = {width, height, depth: firstPhotoLayer + photoLayers, data: larger}
      }
      drawPhoto(planes, map.image.data)
      map.needsUpdate = true
      worn = look.photoSkin!.map
    }
    uniforms.skinPhoto.value.set(
      stamp ? s.skinMapDepth * 0.01 : 0,
      stamp ? s.skinMapRed * 0.01 : 0,
      s.skinMapWarm * 0.01,
      s.skinClusters * 0.01,
    )
    uniforms.skinCoverage.value.set(
      s.skinMapNose * 0.01,
      s.skinMapCheek * 0.01,
      s.skinMapOuter * 0.01,
      stamp ? s.skinMapSheen * 0.01 : 0,
    )
    uniforms.skinSurface.value.set(
      s.skinCheekOil * 0.01,
      s.skinOilBreak * 0.01,
      s.skinPoreZone * 0.01,
      s.skinGrain * 0.01,
    )
    const gain = spectralGain(s, color.set(look.skin).r)
    const scale = s.skinRadius * 0.01
    uniforms.skinGain.value.set(...gain, s.skinSaturation * 0.01)
    uniforms.skinSpread.value.set(scale * s.skinRed, scale * s.skinGreen, scale * s.skinBlue, s.skinScatter * 0.01)
    // Melanin absorbs most of what scatters back, so deep skin glows less red at the shadow edge.
    uniforms.skinSpread.value.w *= 1 - 0.5 * detail.uniforms.skinTrue.value.y
    // For the same reason less light comes through its ears and fingers.
    const passes = 1 - 0.7 * detail.uniforms.skinTrue.value.y
    uniforms.skinBack.value.set(
      s.skinTransmission * 0.01 * passes,
      s.skinDepth,
      s.skinForward * 0.01,
      s.skinShadow * 0.01,
    )
    uniforms.skinOil.value.set(s.skinOil * 0.01, s.skinGloss * 0.01, s.skinZone * 0.01, s.skinSweat * 0.01)
    uniforms.skinLight.value.set(
      s.skinSpecular * 0.01,
      s.skinFuzz * 0.01,
      uniforms.skinLight.value.z,
      ((s.skinIOR - 1) / (s.skinIOR + 1)) ** 2,
    )
    uniforms.skinRelief.value.set(s.skinPoreScale * 0.01, s.skinLines * 0.01, s.skinDry * 0.01, s.skinCavity * 0.01)
    uniforms.skinPattern.value.set(
      s.skinMottle * 0.01,
      s.skinFreckleSize * 0.01,
      s.skinFreckleDark * 0.01,
      s.skinSpots * 0.01,
    )
    uniforms.skinRegion.value.set(s.skinEye * 0.01, s.skinJoint * 0.01, s.skinSun * 0.01, s.skinIndirectAO * 0.01)
    uniforms.skinSpecks.value.set(s.skinBodySpots * 0.01, s.skinNormal * 0.01, s.skinCrevice * 0.01, 0)
    complexion.uniforms.skinFinish.value.set(
      s.skinTexture * 0.01,
      s.skinRoughness * 0.01,
      s.skinFlush * 0.01,
      s.skinFreckles * 0.01,
    )
    return s
  }
  return {
    uniforms,
    update,
    dispose() {
      lut.dispose()
    },
  }
}

// Input coordinates are the undeformed, welded template in metres. Two
// rotated scales keep large pigmentation independent of the pore repeat.
export const skinGLSL =
  microGLSL +
  libraryGLSL +
  bodyPatchGLSL +
  photoGLSL +
  detailGLSL +
  `

uniform vec4 skinPhoto,skinCoverage,skinSurface;
uniform vec4 skinGain,skinOil,skinRelief,skinPattern,skinRegion,skinSpecks;
centroid varying vec2 vOptics;
float skinMask(){
  return (1.-vFeatures.x)*(1.-vFeatures.y)*(1.-smoothstep(.09,.8,vFeatures.w));
}
float patchAt(vec2 p,vec2 center,vec2 size){
  vec2 q=(p-center)/size;
  return exp(-dot(q,q));
}
struct SkinSample {
 vec3 pigment; MicroSample relief;
 float oil; float sweat; float rough; float height; vec2 fold; vec2 variation;
};
SkinSample sampleSkin(vec3 p,vec3 base){
  vec2 q=vec2(abs(p.x),p.y-1.6)*1000.;
  float zone=skinMask();
  float face=smoothstep(1.455,1.52,p.y);
  float front=smoothstep(.054,.094,p.z)*face;
  float eyes=front*patchAt(q,vec2(32.,-2.),vec2(19.,7.));
  float center=front*min(1.,patchAt(q,vec2(0.,-18.),vec2(16.,29.))
                          +patchAt(q,vec2(0.,30.),vec2(45.,24.)));
  float shoulder=patchAt(vec2(abs(p.x),p.y),vec2(.178,1.36),vec2(.106,.08));
  float sun=clamp(shoulder+front*(.25+.7*center+.8*vFeatures.z),0.,1.);
  float region=(.68+.32*face)*(1.-.6*eyes)*(.79+.18*center+.21*vFeatures.z);
  float cheek=front*patchAt(q,vec2(39.,-16.),vec2(25.,18.));
  float nose=front*patchAt(q,vec2(0.,-16.),vec2(15.,25.));
  float pores=skinSurface.z*(nose+cheek);
  region*=1.+pores;
  MicroSample relief=skinNormals(p,skinRelief.x,1.34*zone*region*skinSpecks.y);
  vec4 fine=complexionSample(p/skinRelief.x);
  vec4 broad=complexionSample(p*.277+vec3(.34,.73,.16));
  vec4 spots=complexionSample(p/skinPattern.y+vec3(.021,.051,.011));
  float mottle=.72*(broad.g-.5)+.28*(fine.g-.5);
  float dry=skinRelief.z*smoothstep(.25,.83,broad.g+.24*(fine.a-.5));
  float sweat=skinOil.w*smoothstep(.13,.89,1.-broad.g+.42*(spots.g-.5)+.25*center);
  float oil=clamp(skinOil.x*(.39+.44*fine.g)+skinOil.z*center*.42
                   +.59*sweat-.18*dry,0.,.9);
  float sheen=cheek*skinSurface.x+front*skinSurface.y*(fine.g-.5+fine.r-.5);
  oil=clamp(oil+.64*sheen,0.,.9);
  float rough=complexionRoughness(p,fine)-.155*sheen;
  rough=clamp(rough+zone*(.145*dry-.088*sweat-.046*center*skinOil.z),.22,.94);

  rough=clamp(rough+.119*relief.cavity+.85*relief.variance,.22,.94);
  oil=clamp(oil-.24*relief.cavity,0.,.9);

  // Small bands follow the eye socket and forehead. Suppress subpixel lines.
  float forehead=patchAt(q,vec2(0.,41.),vec2(44.,14.));
  vec2 corner=q-vec2(46.,7.);
  float lines=front*(forehead*pow(.5+.5*cos(.94*q.y+.0019*q.x*q.x+3.*broad.g),9.)
    +patchAt(q,vec2(55.,6.),vec2(10.,9.))*pow(.5+.5*cos(14.*atan(corner.y,corner.x+.001)+2.*fine.g),6.)
    +eyes*pow(.5+.5*cos(q.y*1.97-.004*corner.x*corner.x+4.*broad.g),6.));
  lines*=skinRelief.y*(1.-smoothstep(.7,2.6,fwidth(q.y)));

  float density=mix(skinSpecks.x,skinFinish.w,face);
  float weight=mix(.57,.14+.86*vFeatures.z,face);
  float freckles=density*spots.b*smoothstep(.55-.56*density,.95-.47*density,spots.b+spots.g*.32);
  float pigment=weight*freckles*skinPattern.z*2.+skinPattern.w*broad.b*(.23+.77*sun);
  // Independent scales break up the repeated stamp spacing. The captured
  // map is sampled on the undeformed head so it follows pose and expression.
  if(skinPhoto.w>0.){
    float small=complexionSample(p*1.52/skinPattern.y+.43).b;
    float large=complexionSample(p*.69/skinPattern.y+.16).b;
    pigment+=skinPhoto.w*(nose+cheek)*(.32+1.2*broad.g)*(.61*small+.33*large);
  }
  float red=0.;
  if(skinPhoto.x+skinPhoto.y+skinCoverage.w>0.){
    vec2 uv=(p.xy-vec2(0.,1.59))/.18+.5;
    vec3 detail=texture(dermis,vec3(uv,1.)).rgb;
    float coverage=mix(mix(skinCoverage.z,skinCoverage.y,cheek),skinCoverage.x,nose);
    float fade=front*coverage*(1.-smoothstep(.47,.5,max(abs(uv.x-.5),abs(uv.y-.5))));
    float sheenDetail=detail.b*skinCoverage.w*fade*zone;
    rough=max(.22,rough-.18*sheenDetail);
    oil=min(.9,oil+.46*sheenDetail);
    float spots=fade*detail.r*skinPhoto.x;
    red=fade*(detail.g-128./255.)*skinPhoto.y;
    base*=exp(-spots*mix(vec3(.77,.87,.98),vec3(.38,1.02,1.36),skinPhoto.z));
  }
  vec3 tone=base*skinGain.rgb;
  tone=mix(vec3(dot(tone,vec3(.2126,.7152,.0722))),tone,skinGain.w);
  float joints=exp(-pow(abs(p.y-.477)*19.,2.))+.41*exp(-pow(abs(p.y-.09)*35.,2.));
  float flush=vFeatures.z*(skinFinish.z-.32)+skinPattern.x*mottle+skinRegion.y*joints*.6;
  vec3 varied=tone*exp(vec3(.12,-.34,-.23)*flush-vec3(.87,1.37,1.63)*pigment
                -vec3(.39,.53,.27)*eyes*skinRegion.x-vec3(.29,.47,.68)*sun*skinRegion.z);
  varied*=exp(red*vec3(.27,-.32,-.48));
  varied*=1.+front*skinSurface.w*((fine.r-.5)*.34+(fine.a-.5)*.17+(spots.g-.5)*.18);
  varied*=1.+.136*dry-.19*lines-.081*sweat;
  varied*=exp(-skinSpecks.z*(1.+pores)*relief.cavity*vec3(.30,.39,.45));
  SkinSample sampleData;
  libraryDetail(p,zone,region,relief,varied,rough);
  varied*=bodyVariation(p);
  #ifdef SKIN_PHOTO
  readPhoto(p,skinGain);
  photoHeld*=zone;
  photoColor*=exp(-skinSpecks.z*relief.cavity*vec3(.30,.39,.45));
  varied=mix(varied,photoColor,photoHeld);
  #endif
  #ifdef SKIN_DETAIL
  float extra=skinDetail(p,zone,face,fine,skinBare*skinGain.rgb,varied,rough,oil);
  #endif
  sampleData.relief=relief;
  sampleData.variation=vec2(broad.g,fine.g)-.5;
  vec4 chart=sampleLipChart(p);
  sampleData.fold=vec2(chart.r,chart.a)*lipResponse.y*lipControls.y;
  sampleData.pigment=complexionColor(clamp(mix(tone,varied,zone),.001,1.),p,fine,skinRegion.w,chart.g);
  #ifdef SKIN_DETAIL
  detailLids(p,zone,skinBare*skinGain.rgb,sampleData.pigment);
  detailLips(p,sampleData.pigment);
  #endif
  sampleData.height=((fine.r-.5)*.49*skinFinish.x*(.68+.32*face)+dry*(fine.a-.5)*.28-.82*lines)*zone;
  // A wider dynamic range makes small captured furrows legible under
  // oblique light. Keep the original scan calibration for legacy faces.
  sampleData.height+=mix(2.14,3.65,lipControls.y)*chart.r;
  // A personal chart carries independent roughness and wetness. Only the
  // original scalar scan uses ridge height as a proxy for roughness.
  sampleData.rough=clamp(rough-.28*chart.r*(1.-lipControls.y)+.44*chart.b-.13*chart.a,.2,.95);
  sampleData.oil=mix(oil,.94,chart.a);
  sampleData.sweat=sweat;
  #ifdef SKIN_DETAIL
  sampleData.height+=extra;
  #endif
  return sampleData;
}`
