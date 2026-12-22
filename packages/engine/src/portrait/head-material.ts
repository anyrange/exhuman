import {applyLashSlot, setSlot, slotUniforms} from '../studio/material-slots.ts'
import {lashColor} from './lash-color.ts'
import * as T from 'three'
import {headAsset, lashTypes, dentalDefaults, lashDefaults} from './head-properties.ts'
import epicTables from '../epic/tables.ts'
import type {NumericArray} from '../types/geometry.ts'
import type {
  DentalSettings,
  HeadImage,
  HeadMaterialOptions,
  HeadPart,
  HeadTextureTable,
  LashPigment,
  PortraitHead,
  UpdatePositions,
} from '../types/portrait.ts'
const files = epicTables['portrait/head-textures.json'] as HeadTextureTable

// The same decoded pixel data may be used by two different viewports.
// Textures and shaders themselves are owned and disposed by the portrait.
const images = new Map<string, HeadImage>()
let loading: Promise<void> | undefined,
  ready = false
async function image(id: string): Promise<HTMLImageElement> {
  const [h, w] = files[id].shape
  const response = await fetch(headAsset(id + '.png'))
  if (!response.ok) throw Error('Missing head texture · ' + id)
  const blob = await response.blob()
  const img = new Image()
  img.src = URL.createObjectURL(blob)
  try {
    await img.decode()
  } finally {
    URL.revokeObjectURL(img.src)
  }
  if (img.width !== w || img.height !== h) throw Error('Unexpected texture dimensions · ' + id)
  return img
}
export async function prepareHeadMaterials(): Promise<void> {
  if (typeof Image === 'undefined') return
  if (!loading)
    loading = (async () => {
      await Promise.all(
        ['albedo', 'structure', 'surface', 'detail', ...lashTypes.slice(1)].map(async id => {
          images.set(id, await image(id))
        }),
      )
      ready = true
    })().catch(e => {
      loading = undefined
      throw e
    })
  return loading
}
function texture(id: string, srgb: boolean = false): T.Texture {
  const tex = new T.Texture(images.get(id))
  tex.name = id
  tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}
// LOD0 coverage is a linear single-channel mask. Store it as alpha too,
// so the same coverage is available to clients loading the GLB.
function coverage(id: string): T.CanvasTexture {
  const img = images.get(id)!,
    {width, height} = img
  const canvas = Object.assign(document.createElement('canvas'), {width, height})
  const c = canvas.getContext('2d')!
  c.drawImage(img, 0, 0)
  const pixels = c.getImageData(0, 0, width, height),
    d = pixels.data
  for (let i = 0; i < d.length; i += 4) {
    d[i + 3] = d[i]
    d[i] = d[i + 1] = d[i + 2] = 255
  }
  c.putImageData(pixels, 0, 0)
  const t = new T.CanvasTexture(canvas)
  t.anisotropy = 8
  t.name = id + ' coverage'
  return t
}
export const hasHeadMaps = (): boolean => ready
export function lashTint(settings: LashPigment | null | undefined, color: T.Color): void {
  if (settings) color.fromArray(lashColor(settings))
}
export function lashCards(group: T.Object3D, head: PortraitHead, updatePositions: UpdatePositions): HeadPart {
  const {faces, vertex, uv} = head.layout.lashAtlas
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(vertex.length * 3), 3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(faces, 1))
  const mat = new T.MeshPhysicalMaterial({
    side: T.DoubleSide,
    depthWrite: false,
    transparent: true,
    alphaTest: 0.015,
    specularIntensity: 0.04,
  })
  mat.name = 'Eyelash coverage'
  const obj = new T.Mesh(g, mat)
  obj.name = 'Eyelash cards'
  obj.visible = false
  obj.receiveShadow = true
  group.add(obj)
  let selected: string | undefined
  return {
    update(current: PortraitHead | undefined, opts?: HeadMaterialOptions): void {
      const id = current?.lashStyle,
        s = opts?.creatorLashes || lashDefaults
      obj.visible = !!current && !s.bEnableGrooms && id !== 'none' && images.has(id!)
      if (!obj.visible) return
      if (selected !== id) {
        mat.map?.dispose()
        mat.map = coverage(id!)
        mat.needsUpdate = true
        selected = id
      }
      mat.roughness = s.Roughness
      lashTint(s, mat.color)
      applyLashSlot(mat, opts ?? {})
      updatePositions(g, vertex, current!.lashes)
    },
    dispose() {
      obj.removeFromParent()
      g.dispose()
      mat.map?.dispose()
      mat.dispose()
    },
  }
}

const shader = `
uniform vec4 tintTeeth,finishTeeth;
uniform sampler2D dentalBase;
uniform sampler2D dentalStructure;
uniform sampler2D dentalSurface;
uniform vec3 enamelTint;
uniform float whiteness;
uniform float gumTone;
uniform vec3 gingivaTint;
uniform vec3 plaqueTint;
uniform float plaqueAmount;
vec3 dentalHue(vec3 c,float dh,float ds) {
  float hi=max(max(c.r,c.g),c.b),lo=min(min(c.r,c.g),c.b);
  float d=max(.000001,hi-lo),s=clamp((hi-lo)/max(.000001,hi)+ds,0.,1.);
  float h=(hi==c.r?(c.g-c.b)/d:hi==c.g?2.+(c.b-c.r)/d:4.+(c.r-c.g)/d)/6.;
  vec3 z=abs(fract(h+dh+vec3(0.,2./3.,1./3.))*6.-3.);
  return hi*mix(vec3(1.),clamp(z-1.,0.,1.),s);
}
// M_teeth_unified. Structure = mask 1 R,G,A. Surface = mask 2 R,G,B.
vec4 dentalColor(vec2 coords,out float spec){
  vec3 base=texture2D(dentalBase,coords).rgb;
  vec3 a=texture2D(dentalStructure,coords).rgb;
  vec3 b=texture2D(dentalSurface,coords).rgb;
  float occlusion=pow(b.r,1.5);
  float enamel=a.r,tongue=a.b;
  vec3 tooth=base*.75*enamelTint*mix(vec3(1.),vec3(.846875,.910196,1.),b.g);
  vec3 gum=.65*dentalHue(base,-.03,.03)*gingivaTint;
  // Change enamel and gingiva before mixing the tissue masks. Preserve
  // texture, occlusion and the user's separate color multipliers.
  float bright=max(0.,whiteness);
  tooth=mix(tooth,vec3(dot(tooth,vec3(.2126,.7152,.0722))),.86*bright);
  tooth*=mix(vec3(1.),vec3(.76,.59,.38),max(0.,-whiteness))*(1.+.78*bright);
  gum*=mix(vec3(1.),gumTone<0.?vec3(1.16,.43,.39):vec3(1.24,1.91,2.16),abs(gumTone));
  vec3 color=mix(mix(gum,tooth,enamel),base,tongue);
  float plaque=plaqueAmount<=0.?0.:enamel*smoothstep(1.-plaqueAmount,1.,a.g);
  color*=mix(vec3(1.),plaqueTint,plaque);
  color*=mix(vec3(1.),.72*vec3(1.,.805458,.65),b.b);
  float rough=mix(mix(.25,.17,enamel),.35,tongue)+.25*b.b;
  spec=2.*mix(mix(.35,.09,enamel),.35,tongue)*occlusion;
  if(tintTeeth.a>0.){
    if(tintTeeth.x>=0.)color=mix(color,tintTeeth.rgb*mix(vec3(1.),color,finishTeeth.w),tintTeeth.a);
    if(finishTeeth.x>=0.)rough=mix(rough,finishTeeth.x,tintTeeth.a);
    if(finishTeeth.z>=0.)spec=mix(spec,finishTeeth.z*2.*occlusion,tintTeeth.a);
  }
  return vec4(color*occlusion,rough);
}
`

// Only the studio key has a full shadow map. Restrict direct illumination
// from all four lamps to the moving aperture of the mouth. This is a local
// lighting approximation, kept out of the baked base color.
const occlusion = `
uniform mat4 modelViewMatrix;
uniform vec2 opening;
varying vec3 localMouth;
float oralLight(vec3 dir){
  vec3 l=normalize((vec4(dir,0.)*modelViewMatrix).xyz);
  float travel=max(0.,-localMouth.z)/max(.0001,l.z);
  vec2 hit=localMouth.xy+travel*l.xy;
  float boundary=length(hit/opening);
  return (1.-smoothstep(.55,1.45,boundary))*smoothstep(.03,.4,l.z);
}
`
const shaders = new WeakMap<T.Material, Record<string, T.IUniform>>()
export function dentalMaterial(): {
  mat: T.MeshPhysicalMaterial
  update(s: DentalSettings | undefined, a: NumericArray, look?: HeadMaterialOptions): void
  dispose(): void
} {
  const mat = new T.MeshPhysicalMaterial({
    side: T.DoubleSide,
    roughness: 1,
    metalness: 0,
    normalMap: texture('detail'),
    map: texture('albedo', true),
  })
  mat.name = 'Enamel and gums'
  const uniforms = {
    ...slotUniforms('Teeth'),
    lipCentre: {value: new T.Vector3()},
    opening: {value: new T.Vector2()},
    dentalBase: {value: mat.map},
    dentalStructure: {value: texture('structure')},
    dentalSurface: {value: texture('surface')},
    whiteness: {value: 0},
    gumTone: {value: 0},
    enamelTint: {value: new T.Color()},
    gingivaTint: {value: new T.Color()},
    plaqueTint: {value: new T.Color()},
    plaqueAmount: {value: 0},
  }
  shaders.set(mat, uniforms)
  mat.onBeforeCompile = p => {
    Object.assign(p.uniforms, uniforms)
    p.vertexShader =
      'uniform vec3 lipCentre; varying vec3 localMouth;\n' +
      p.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalMouth=position-lipCentre;')
    p.fragmentShader =
      shader +
      occlusion +
      p.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
        float dentistrySpec;
        vec4 enamelLayer=dentalColor(vMapUv,dentistrySpec);
        diffuseColor.rgb*=enamelLayer.rgb;
      `,
        )
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor=enamelLayer.a;`)
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
        vec3 seen=normalize(vViewPosition);
        float dim=smoothstep(0.,.05,dot(reflect(-seen,nonPerturbedNormal),seen));
        material.specularColor*=dentistrySpec*dim;
        material.specularF90*=dentistrySpec*dim;
      `,
        )
        .replace(
          '#include <lights_fragment_begin>',
          T.ShaderChunk.lights_fragment_begin.replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            'getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=oralLight(directLight.direction);',
          ),
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse*=mix(.18,.94,smoothstep(-.043,-.004,localMouth.z));
      `,
        )
  }
  return {
    mat,
    update(s: DentalSettings = dentalDefaults, a: NumericArray, look: HeadMaterialOptions = {}): void {
      setSlot(uniforms, 'Teeth', look)
      const top = 12104 * 3,
        low = 12071 * 3,
        left = 6135 * 3,
        right = 12074 * 3
      uniforms.lipCentre.value.set(
        (a[left] + a[right]) / 2,
        (a[top + 1] + a[low + 1]) / 2,
        (a[top + 2] + a[low + 2]) * 0.35 + (a[left + 2] + a[right + 2]) * 0.15,
      )
      uniforms.opening.value.set(
        Math.max(0.004, Math.abs(a[left] - a[right]) * 0.54),
        Math.max(0.002, Math.abs(a[top + 1] - a[low + 1]) * 0.5 - 0.003),
      )
      uniforms.whiteness.value = s.Whiteness ?? 0
      uniforms.gumTone.value = s.GumTone ?? 0
      uniforms.enamelTint.value.fromArray(s.TeethColor)
      uniforms.gingivaTint.value.fromArray(s.GumColor)
      uniforms.plaqueTint.value.fromArray(s.PlaqueColor)
      uniforms.plaqueAmount.value = s.PlaqueAmount
    },
    dispose() {
      shaders.delete(mat)
      for (const k of ['dentalBase', 'dentalStructure', 'dentalSurface'] as const) uniforms[k].value!.dispose()
      mat.normalMap!.dispose()
      mat.dispose()
    },
  }
}

// Bake the same editable shader, sampled in DNA UV coordinates, once per
// export. Color and linear roughness are packed into a single GPU readback.
export function bakeDental(
  renderer: T.WebGLRenderer,
  material: T.MeshPhysicalMaterial,
  resolution: number = 2048,
): {mat: T.MeshStandardMaterial; dispose(): void} | undefined {
  const uniforms = shaders.get(material)
  if (!uniforms) return
  const size = Math.min(resolution || 2048, 2048, renderer.capabilities.maxTextureSize)
  const previous = renderer.getRenderTarget()
  const target = new T.WebGLRenderTarget(size, size, {depthBuffer: false, stencilBuffer: false})
  const plane = new T.PlaneGeometry(2, 2)
  const op = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 v; void main(){v=uv;gl_Position=vec4(position,1.);}',
    fragmentShader:
      shader +
      `
      varying vec2 v;
      void main(){
        float spec;
        vec4 layer=dentalColor(v,spec);
        gl_FragColor=sRGBTransferOETF(layer);
      }`,
  })
  const data = new Uint8Array(size * size * 4),
    rough = new Uint8Array(size * size * 4)
  try {
    renderer.setRenderTarget(target)
    renderer.render(new T.Mesh(plane, op), new T.Camera())
    renderer.readRenderTargetPixels(target, 0, 0, size, size, data)
  } finally {
    renderer.setRenderTarget(previous)
    target.dispose()
    plane.dispose()
    op.dispose()
  }
  for (let i = 0; i < data.length; i += 4) {
    rough[i] = rough[i + 3] = 255
    rough[i + 1] = data[i + 3]
    data[i + 3] = 255
  }
  const map = new T.DataTexture(data, size, size),
    roughnessMap = new T.DataTexture(rough, size, size)
  map.name = 'Dental base color'
  map.colorSpace = T.SRGBColorSpace
  roughnessMap.name = 'Dental roughness'
  map.needsUpdate = roughnessMap.needsUpdate = true
  const mat = new T.MeshStandardMaterial({
    name: material.name,
    map,
    normalMap: material.normalMap,
    roughnessMap,
    metalnessMap: roughnessMap,
    side: T.DoubleSide,
  })
  return {
    mat,
    dispose() {
      map.dispose()
      roughnessMap.dispose()
      mat.dispose()
    },
  }
}
