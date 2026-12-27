// A drawn look for the whole stage: two flat tones per colour, ink lines, and hair as closed locks.
// It changes how the character is drawn, never what it is made of: every material goes on computing its own
// colour, and only the light on top is replaced. `restore` gives each material its own shader back.
import * as T from 'three'
import {groomShell} from '../hair-studio/locks/game-shell.ts'
import type {Look} from '../types/state.ts'

/** What a material is, for how it takes light. */
const kinds = {cloth: 0, skin: 1, eye: 2, hair: 3, fine: 4} as const
type Kind = keyof typeof kinds
type Patched = Pick<T.Material, 'onBeforeCompile' | 'customProgramCacheKey' | 'toneMapped'>

export interface ToonFigure {
  group: T.Object3D
  mesh: T.Mesh
  studio?: {root: T.Object3D; view?: {fibers: {out: Float32Array}} | null | undefined} | null | undefined
}

/** The middle of the head at rest, in metres. */
const headCenter = new T.Vector3(0, 1.61, 0.02)

const opaque = '#include <opaque_fragment>'
const header = /* glsl */ `
uniform vec3 toonHead;
uniform float toonShadow;
uniform mat3 toonTurn;
`
/** `KIND` is written into the source, so that every kind compiles only what it needs. */
const drawn = (kind: number, skin: boolean) => /* glsl */ `
{
  #ifdef STANDARD
  vec3 toonColor=${skin ? 'mix(surface.albedo,surface.baseColor,.8)' : 'diffuseColor.rgb'};
  vec3 toonNormal=nonPerturbedNormal;
  vec3 toonEye=normalize(vViewPosition);
  vec3 fromHead=-vViewPosition-toonHead;
  #if ${kind} == ${kinds.skin}
    // Drawn faces are shaded as one simple form. Nose and lids would break the shadow into spots.
    float onFace=1.-smoothstep(.105,.15,length(fromHead));
    toonNormal=normalize(mix(toonNormal,normalize(fromHead),.82*onFace));
  #endif
  #if NUM_DIR_LIGHTS > 0
    vec3 toonLight=directionalLights[0].direction;
  #else
    vec3 toonLight=normalize(vec3(-.4,.7,.6));
  #endif
  float level=dot(toonNormal,toonLight);
  float soft=max(.012,fwidth(level)*.8);
  float lit=smoothstep(.06-soft,.06+soft,level);
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && ${kind} != ${kinds.hair}
    float open=getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,1.,directionalLightShadows[0].shadowBias,directionalLightShadows[0].shadowRadius,vDirectionalShadowCoord[0]);
    #if ${kind} == ${kinds.skin}
      // A fringe shades the forehead. Further down its shadow would only look like a stain.
      open=mix(open,1.,onFace*(1.-smoothstep(.012,.03,(fromHead*toonTurn).y)));
    #endif
    lit=min(lit,smoothstep(.35,.65,open));
  #endif
  #if ${kind} == ${kinds.skin}
    vec3 shade=vec3(.84,.63,.61);
  #elif ${kind} == ${kinds.hair}
    vec3 shade=vec3(.52,.48,.62);
  #else
    vec3 shade=vec3(.60,.56,.70);
  #endif
  vec3 toon=toonColor*mix(vec3(1.),shade,(1.-lit)*toonShadow);
  #if ${kind} == ${kinds.eye}
    // Eyes stay bright under any light and keep only the sparkle of their gloss.
    vec3 gloss=max(outgoingLight-diffuseColor.rgb,vec3(0.));
    float grey=dot(diffuseColor.rgb,vec3(.333));
    toon=max(vec3(0.),mix(vec3(grey),diffuseColor.rgb,1.35))*1.55+vec3(smoothstep(.25,.4,max(gloss.r,gloss.b)));
  #elif ${kind} == ${kinds.fine}
    // Brows and lashes are drawn in ink.
    toon=toonColor*.45;
    diffuseColor.a=min(1.,diffuseColor.a*1.7);
  #elif ${kind} == ${kinds.hair}
    // One band of light around the crown, broken up where locks meet.
    vec3 round=normalize(fromHead)*toonTurn,own=toonNormal*toonTurn;
    float around=atan(round.x,round.z);
    float ragged=.03*sin(around*19.)+.012*sin(around*43.+1.7);
    float band=abs(mix(round.y,own.y,.2)-.56+ragged);
    float shine=(1.-smoothstep(.045,.06,band))*lit*smoothstep(.1,.35,dot(toonNormal,toonEye));
    toon+=shine*(toonColor*1.4+vec3(.05,.05,.065));
  #elif ${kind} == ${kinds.cloth} || ${kind} == ${kinds.skin}
    float edge=1.-max(0.,dot(toonNormal,toonEye));
    toon+=toonColor*.32*smoothstep(.7,.74,edge*lit);
  #endif
  outgoingLight=toon;
  #endif
}
`

const inkVertex = /* glsl */ `
uniform vec2 screen;
uniform float width;
void main(){
  vec4 view=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*view;
  vec2 across=(projectionMatrix*vec4(normalMatrix*normal,0.)).xy*screen;
  gl_Position.xy+=across/max(length(across),1.e-6)*width*2./screen*gl_Position.w;
}`
const inkFragment = 'uniform vec3 ink; void main(){gl_FragColor=vec4(ink,1.);\n#include <colorspace_fragment>\n}'

const isBody = (mesh: T.Object3D, figure: ToonFigure) => mesh === figure.mesh
const isEye = (material: T.Material) => material.name === 'Cornea and iris'
/** Hairs of the face. Lace, glass and other clear parts of the outfit keep the tones of cloth. */
const fine = new Set(['Individual brow hairs', 'Articulated lashes', 'Eyelash cards', 'Lashes', 'Beard hairs'])
/** Meshes too thin or too clear for a line around them. */
const lined = ({material, name}: T.Mesh): boolean =>
  name !== 'Teeth' &&
  !fine.has(name) &&
  [material].flat().some(m => m.visible && !m.transparent && !(m.alphaTest > 0) && !isEye(m))

/** Average the normals over their neighbours, so that a shadow edge runs along a lock instead of along the grid. */
function calmNormals(geometry: T.BufferGeometry, passes: number): void {
  const normal = geometry.attributes.normal.array as Float32Array,
    index = geometry.index!.array,
    sum = new Float32Array(normal.length)
  for (let pass = 0; pass < passes; pass++) {
    sum.set(normal)
    for (let i = 0; i < index.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const to = 3 * index[i + k],
          from = 3 * index[i + ((k + 1) % 3)]
        for (let c = 0; c < 3; c++) sum[to + c] += normal[from + c]
      }
    for (let v = 0; v < normal.length; v += 3) {
      const length = Math.hypot(sum[v], sum[v + 1], sum[v + 2]) || 1
      for (let c = 0; c < 3; c++) normal[v + c] = sum[v + c] / length
    }
  }
}

export function toonStage(scene: T.Scene) {
  const headToView = new T.Matrix4()
  const patched = new Map<T.Material, Patched>()
  const uniforms = {
    toonHead: {value: new T.Vector3()},
    toonShadow: {value: 1},
    /** Turns the head at rest into view space, for what follows the head and not the camera. */
    toonTurn: {value: new T.Matrix3()},
  }
  const ink = new T.ShaderMaterial({
    vertexShader: inkVertex,
    fragmentShader: inkFragment,
    side: T.BackSide,
    uniforms: {
      screen: {value: new T.Vector2(1, 1)},
      width: {value: 1},
      ink: {value: new T.Color('#1d1216')},
    },
  })
  ink.toneMapped = false
  const layer = new T.Group()
  layer.name = 'Toon'
  layer.visible = false
  layer.matrixWorldAutoUpdate = false
  scene.add(layer)
  const lines = new Map<T.Mesh, T.Mesh>()
  const hairColor = new T.MeshStandardMaterial({name: 'Drawn hair'})
  let hair: T.Mesh | undefined, source: Float32Array | undefined, hidden: T.Object3D | undefined

  function patch(material: T.Material, kind: Kind, body: boolean): void {
    if (patched.has(material) || (material as T.ShaderMaterial).isShaderMaterial) return
    const {onBeforeCompile, customProgramCacheKey, toneMapped} = material,
      own = Object.hasOwn(material, 'onBeforeCompile'),
      keyed = Object.hasOwn(material, 'customProgramCacheKey')
    // Three reads the cache key from the function, which this one hides.
    const key = `toon/${kind}/${keyed ? customProgramCacheKey.call(material) : onBeforeCompile.toString()}`
    patched.set(material, {onBeforeCompile, customProgramCacheKey, toneMapped})
    material.onBeforeCompile = (shader, renderer) => {
      if (own) onBeforeCompile.call(material, shader, renderer)
      Object.assign(shader.uniforms, uniforms)
      shader.fragmentShader = header + shader.fragmentShader.replace(opaque, drawn(kinds[kind], body) + '\n' + opaque)
    }
    material.customProgramCacheKey = () => key
    material.toneMapped = false
    material.needsUpdate = true
  }
  function restore(): void {
    for (const [material, was] of patched) {
      Object.assign(material, was)
      material.needsUpdate = true
    }
    patched.clear()
    layer.visible = false
  }
  function drawHair(figure: ToonFigure, look: Look): void {
    const studio = figure.studio,
      out = studio?.root.visible ? studio.view?.fibers.out : undefined
    if (hair) hair.visible = !!out
    if (!studio || !out) return
    if (out !== source) {
      const geometry = groomShell({out})
      calmNormals(geometry, 14)
      if (hair) {
        hair.geometry.dispose()
        hair.geometry = geometry
      } else {
        hair = new T.Mesh(geometry, hairColor)
        hair.castShadow = true
        hair.matrixAutoUpdate = false
        layer.add(hair)
      }
      hair.visible = true
      source = out
    }
    hairColor.color.set(look.hairColor)
    hair!.matrixWorld.copy(studio.root.parent!.matrixWorld)
    studio.root.visible = false
    hidden = studio.root
  }
  function outline(figure: ToonFigure): void {
    const seen = new Set<T.Mesh>()
    const add = (mesh: T.Mesh): void => {
      if (!mesh.geometry.attributes.normal || !lined(mesh) || (mesh as T.InstancedMesh).isInstancedMesh) return
      seen.add(mesh)
      let line = lines.get(mesh)
      if (!line) {
        line = new T.Mesh(mesh.geometry, ink)
        line.matrixAutoUpdate = false
        line.frustumCulled = false
        lines.set(mesh, line)
        layer.add(line)
      }
      line.geometry = mesh.geometry
      line.matrixWorld.copy(mesh.matrixWorld)
    }
    figure.group.traverseVisible(object => (object as T.Mesh).isMesh && add(object as T.Mesh))
    if (hair?.visible) add(hair)
    for (const [mesh, line] of lines) {
      line.visible = seen.has(mesh)
      if (mesh.parent) continue
      line.removeFromParent()
      lines.delete(mesh)
    }
  }
  /** Call before Three collects what to draw. Answers whether the stage is drawn. */
  function begin(figure: ToonFigure, look: Look | undefined, camera: T.Camera, size: T.Vector2): boolean {
    if (look?.style !== 'toon' || look.shade !== 'studio') {
      if (patched.size) restore()
      return false
    }
    layer.visible = true
    drawHair(figure, look)
    figure.group.traverseVisible(object => {
      const mesh = object as T.Mesh
      if (!mesh.isMesh) return
      for (const material of [mesh.material].flat()) {
        const body = isBody(mesh, figure)
        patch(material, body ? 'skin' : isEye(material) ? 'eye' : fine.has(mesh.name) ? 'fine' : 'cloth', body)
      }
    })
    patch(hairColor, 'hair', false)
    // Hair hangs in the space of the head at rest, whatever the pose.
    headToView.multiplyMatrices(camera.matrixWorldInverse, (figure.studio?.root.parent ?? figure.group).matrixWorld)
    uniforms.toonHead.value.copy(headCenter).applyMatrix4(headToView)
    uniforms.toonTurn.value.setFromMatrix4(headToView)
    uniforms.toonShadow.value = (look.toonShadow ?? 100) / 100
    const share = look.toonLines ?? 50
    if (share) {
      ink.uniforms.screen.value.copy(size)
      // A share of the picture, so that a small and a large render of one view look the same.
      ink.uniforms.width.value = (share / 50) * 0.0014 * size.y
      outline(figure)
    } else for (const line of lines.values()) line.visible = false
    return true
  }
  function end(): void {
    if (hidden) hidden.visible = true
    hidden = undefined
  }
  function dispose(): void {
    end()
    restore()
    hair?.geometry.dispose()
    hairColor.dispose()
    ink.dispose()
    layer.removeFromParent()
  }
  return {begin, end, restore, dispose}
}
