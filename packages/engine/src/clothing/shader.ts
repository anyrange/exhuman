import {nightDesigns} from './night.ts'
import {surfaceProfile} from './night-surface.ts'
import {textileURL} from './textile-pack.ts'
import {installMetal} from './metal.ts'
import * as T from 'three'
import {stockingDetail} from './stocking-pack.ts'
import {receiveSoftbox} from '../studio/softbox.ts'
import {shaderOptions, materialFields, normalizeMaterial, stockingFoldSlot} from './shader-settings.ts'
import {installFabric, knitShadowShader} from './shader-glsl.ts'
import {bindTwill} from './shader-twill.ts'
import {bindWool} from './shader-wool.ts'
import type {
  BrowserImage,
  ColorUniform,
  GarmentImageBinding,
  GarmentImageResource,
  GarmentMaterialInput,
  GarmentMaterialOptions,
  GarmentMaterialState,
  GarmentMaterialWithDefines,
  GarmentUniforms,
  KnitCasterMaterial,
  KnitShadowMesh,
  KnitShadowState,
  ShaderField,
  ShaderSourcePair,
} from '../types/damage.ts'

export * from './shader-settings.ts'

declare const Image: (new () => BrowserImage) | undefined

// Keep scalar inputs and texture resources out of userData. Exports can rely
// on the standard material's PBR fallback even after cloning a scene.
const owners = new WeakMap<T.Material, GarmentMaterialState>()
const textures = new Map<string, GarmentImageResource>()
const stockingWeave = '/stockings/stocking-weave.png'
const stockingFolds = '/stockings/stocking-folds.png'
const allFields = new Map<string, ShaderField>(
  shaderOptions.flatMap(([id]) => materialFields(id, 2)).map(f => [f.key, f]),
)
const diagnostics = ['none', 'strain', 'contact', 'damage']

export function garmentUniforms(material: T.Material): GarmentUniforms | undefined {
  return owners.get(material)?.uniforms
}

// Fitted preview only. Keep the two lightweight packing variants between
// grabs. Neither draws while settled and neither is part of the export.
const shadows = new WeakMap<T.Mesh, KnitShadowState>()
function knitCaster(source: ShaderSourcePair): KnitCasterMaterial {
  const material = new T.ShaderMaterial({
    ...knitShadowShader(source),
    clipping: true,
    uniforms: {
      knitDensity: {value: new T.Vector4()},
      knitOptions: {value: new T.Vector4()},
      knitMask: {value: null},
      knitMaskSet: {value: false},
      knitOpacity: {value: null},
      knitOpacitySet: {value: false},
      referencePosition: {value: new T.Vector3()},
      nearDistance: {value: 0},
      farDistance: {value: 1},
    },
  }) as KnitCasterMaterial
  material.depthPacking = T.RGBADepthPacking
  return material
}
function prepareKnitShadow(
  renderer: T.WebGLRenderer,
  mesh: KnitShadowMesh,
  camera: T.Camera,
  light: T.PerspectiveCamera | T.OrthographicCamera,
  geometry: T.BufferGeometry,
  material: T.ShaderMaterial,
  group: T.GeometryGroup | null,
) {
  const state = shadows.get(mesh)!
  const region = group ? mesh.material[group.materialIndex!] : (mesh.material as unknown as T.MeshStandardMaterial)
  const {uniforms} = material
  const u = garmentUniforms(region)
  // One depth material serves every group, including an ordinary ribbed
  // cuff or an artist's replacement fabric. Refresh for each draw.
  if (state.active && u?.g_knitVersion.value === 2 && !u.g_diagnostic.value) {
    const angle = T.MathUtils.degToRad(u.g_rotation.value),
      scale = u.g_mapScale.value
    uniforms.knitDensity.value.set(
      region.opacity,
      u.g_frostBodyCoverage.value,
      u.g_frostFootCoverage.value,
      u.g_thinningStretch.value,
    )
    uniforms.knitOptions.value.set(
      u.g_regionFoot.value,
      +u.g_tensionMode.value,
      scale * Math.cos(angle),
      scale * Math.sin(angle),
    )
    uniforms.knitMask = u.g_footMask
    uniforms.knitMaskSet = u.g_footMaskSet
    uniforms.knitOpacity = u.g_opacityMap
    uniforms.knitOpacitySet = u.g_opacityMapSet
  } else uniforms.knitDensity.value.x = 0
  if (material === mesh.customDistanceMaterial) {
    uniforms.referencePosition.value.setFromMatrixPosition(light.matrixWorld)
    uniforms.nearDistance.value = light.near
    uniforms.farDistance.value = light.far
  }
  material.uniformsNeedUpdate = true
}
// Three tracks uploads by geometry and frame. The shadow pass uses the
// next frame's counter, so a caster that stops casting can miss its first
// ordinary pose upload. Give lifted draws a separate cache identity while
// sharing the exact same dynamic buffers, cut, draw groups and bounds.
function liftedView(surface: T.BufferGeometry): T.BufferGeometry {
  const view = new T.BufferGeometry()
  view.index = surface.index
  view.attributes = surface.attributes
  view.groups = surface.groups
  view.drawRange = surface.drawRange
  if (!surface.boundingSphere) surface.computeBoundingSphere()
  if (!surface.boundingBox) surface.computeBoundingBox()
  view.boundingSphere = surface.boundingSphere
  view.boundingBox = surface.boundingBox
  return view
}
export function syncKnitShadow(mesh: KnitShadowMesh, active: boolean): void {
  let cast = false
  for (const material of mesh.material) {
    const u = garmentUniforms(material)
    if (u?.g_knitVersion.value !== 2) continue
    const lifted = !!active && !u.g_diagnostic.value
    if (material.forceSinglePass === lifted) {
      material.forceSinglePass = !lifted
      material.needsUpdate = true
    }
    if (lifted && material.opacity > 0) cast = true
  }
  let state = shadows.get(mesh)
  if (cast && !state) {
    state = {before: mesh.onBeforeShadow, surface: mesh.geometry, lifted: liftedView(mesh.geometry)}
    shadows.set(mesh, state)
    mesh.customDepthMaterial = knitCaster(T.ShaderLib.depth)
    mesh.customDistanceMaterial = knitCaster(T.ShaderLib.distanceRGBA)
    mesh.onBeforeShadow = prepareKnitShadow as unknown as T.Mesh['onBeforeShadow']
  }
  if (state) {
    state.active = cast
    mesh.geometry = cast ? state.lifted : state.surface
  }
  mesh.castShadow = cast
}
export function disposeKnitShadow(mesh: T.Mesh): void {
  const state = shadows.get(mesh)
  if (!state) return
  mesh.castShadow = false
  mesh.onBeforeShadow = state.before
  mesh.geometry = state.surface
  // Only the original geometry owns the shared GPU buffers.
  state.lifted.attributes = {}
  state.lifted.index = null
  state.lifted.dispose()
  shadows.delete(mesh)
  mesh.customDepthMaterial!.dispose()
  mesh.customDistanceMaterial!.dispose()
  mesh.customDepthMaterial = mesh.customDistanceMaterial = undefined
}

function newUniforms(): GarmentUniforms {
  const uniforms: Record<string, T.IUniform<unknown>> = {
    g_pullEdges: {value: new Float32Array(256)},
    g_pullRect: {value: new T.Vector4()},
    g_pullViewport: {value: new T.Vector4()},
    g_pullCount: {value: 0},
    g_pullFade: {value: 0},
    g_builtinWeave: {value: false},
    g_tearTable: {value: null},
    g_tearAtlas: {value: null},
    g_tearRange: {value: new T.Vector2()},
    g_ribbon: {value: false},
    g_regionFoot: {value: 0},
    g_regionBand: {value: false},
    g_legOpacity: {value: -1},
    g_diagnostic: {value: 0},
    g_kind: {value: 0},
    g_woolLoops: {value: null},
    g_twill: {value: null},
    g_knitVersion: {value: 1},
  }
  for (const [key, field] of allFields) {
    const u = 'g_' + key
    let value: unknown = field.default
    if (field.type === 'texture') {
      value = null
      uniforms[u + 'Set'] = {value: false}
    }
    if (field.type === 'color') value = new T.Color(value as T.ColorRepresentation)
    uniforms[u] = {value}
  }
  return uniforms as GarmentUniforms
}

// Bind each map immediately, but let panels using the same redraw callback
// present their changes together. A panel may disappear before the frame.
const pendingMaps = new Set<GarmentImageBinding>()
let mapFrame = false
function presentMaps() {
  mapFrame = false
  const ready = [...pendingMaps],
    drawn = new Set<() => void>()
  pendingMaps.clear()
  for (const {state, resource, apply} of ready) {
    if (!resource.listeners.has(apply) || !state.refresh || drawn.has(state.refresh)) continue
    drawn.add(state.refresh)
    state.refresh()
  }
}
function refreshMap(binding: GarmentImageBinding) {
  pendingMaps.add(binding)
  if (mapFrame) return
  mapFrame = true
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(presentMaps)
  else queueMicrotask(presentMaps)
}

// A linked pair of stockings typically shares all of its images, as do the
// in-flight and committed versions of a project while dragging a control.
function releaseImage(state: GarmentMaterialState, key: string) {
  const binding = state.images.get(key)
  if (!binding) return
  pendingMaps.delete(binding)
  state.images.delete(key)
  const {resource, apply} = binding
  resource.listeners.delete(apply)
  if (!resource.listeners.size) {
    textures.delete(resource.id)
    resource.texture.dispose()
  }
  state.uniforms['g_' + key].value = null
  state.uniforms['g_' + key + 'Set'].value = false
}
function assignImage(state: GarmentMaterialState, key: string, uri: string | null | undefined) {
  // A compile-only material needs the map defines, never the image bytes.
  if (state.precompile) return
  if (uri === state.images.get(key)?.uri) return
  releaseImage(state, key)
  if (!uri || typeof Image === 'undefined') return
  const srgb = key === 'colorMap' || key === 'emissionMap'
  const id = (srgb ? 'color:' : 'data:') + uri
  let resource = textures.get(id)
  if (!resource) {
    const image = new Image(),
      texture = new T.Texture(image)
    texture.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
    texture.wrapS = texture.wrapT = T.RepeatWrapping
    texture.anisotropy = 4
    let loaded = () => {}
    resource = {id, texture, listeners: new Set(), ready: false, loaded: new Promise(resolve => (loaded = resolve))}
    textures.set(id, resource)
    image.onerror = loaded
    image.onload = () => {
      loaded()
      if (!resource!.listeners.size) return
      if (uri !== stockingFolds && uri !== stockingWeave && (image.naturalWidth > 512 || image.naturalHeight > 512))
        return
      resource!.ready = true
      texture.needsUpdate = true
      for (const listener of resource!.listeners) listener(true)
    }
    image.src = uri
  }
  const apply = (refresh: boolean) => {
    state.uniforms['g_' + key].value = resource.texture
    state.uniforms['g_' + key + 'Set'].value = true
    if (refresh && state.refresh) refreshMap(binding)
  }
  const binding: GarmentImageBinding = {state, resource, uri, apply}
  resource.listeners.add(apply)
  state.images.set(key, binding)
  if (resource.ready) apply(false)
}

// An export may run right after a fit or a material change. Wait for the same
// image objects that drive the shader, including their size checks.
export async function readyGarmentMaps(group: T.Object3D): Promise<void> {
  const pending = new Set<GarmentImageResource>()
  group.traverseVisible(object => {
    const {material} = object as T.Mesh
    for (const m of material ? [material].flat() : [])
      for (const {resource} of owners.get(m)?.images.values() ?? []) if (!resource.ready) pending.add(resource)
  })
  for (const resource of pending) {
    await resource.loaded
    if (resource.ready || [stockingFolds, stockingWeave].includes(resource.id.slice(resource.id.indexOf(':') + 1)))
      continue
    throw Error('A garment texture could not load. Check the material maps before exporting.')
  }
}

function changed(state: GarmentMaterialState, input?: GarmentMaterialInput | null): boolean {
  if (!state.settings || input?.shader !== state.shader) return true
  if (input?.knitVersion !== state.previous!.knitVersion) return true
  for (const field of materialFields(state.settings.shader, state.settings.knitVersion)) {
    if (input?.[field.key] !== state.previous![field.key]) return true
  }
  return false
}
export function updateGarmentMaterial(
  material: GarmentMaterialWithDefines,
  input?: GarmentMaterialInput | null,
  options: GarmentMaterialOptions = {},
): T.MeshStandardMaterial {
  const state = owners.get(material)
  if (!state) return material
  const {uniforms} = state
  if (options.refresh) state.refresh = options.refresh
  uniforms.g_ribbon.value = options.type === 'ribbon'
  const oldBand = uniforms.g_regionBand.value
  if (options.region != null) {
    uniforms.g_regionFoot.value = ['foot', 'heel', 'toe'].includes(options.region) ? 1 : 0
    uniforms.g_regionBand.value = options.region === 'band'
  }
  uniforms.g_legOpacity.value = Number.isFinite(options.legOpacity) ? options.legOpacity! : -1
  const mode = Math.max(0, diagnostics.indexOf(options.diagnostic!))
  const fallback = options.type === 'stocking' ? 'hosiery' : 'woven'
  const changedSettings =
    state.fallback !== fallback || oldBand !== uniforms.g_regionBand.value || changed(state, input)
  if (!changedSettings && uniforms.g_diagnostic.value === mode) return material
  if (changedSettings) {
    const settings = normalizeMaterial(input, fallback)
    state.shader = input?.shader
    state.previous = {...input}
    state.settings = settings
    state.fallback = fallback
    const {shader, color, roughness, metalness, opacity} = settings
    // Reuse the fold slot so a custom map replaces the built-in one. Keep
    // the asset URL out of project settings, clones and motion cache keys.
    const stocking = options.type === 'stocking' && shader === 'hosiery'
    if (stocking !== !!material.defines!.CLOTH_STOCKING) {
      if (stocking) material.defines!.CLOTH_STOCKING = 1
      else delete material.defines!.CLOTH_STOCKING
      material.needsUpdate = true
    }
    const weave = stockingDetail && stocking && !uniforms.g_regionBand.value && !settings.weaveNormalMap
    uniforms.g_builtinWeave.value = weave
    const folds =
      stockingDetail && stockingFoldSlot(options.type, options.region ?? material.name, shader) && !settings.wrinkleMap
    if (folds !== !!material.defines!.CLOTH_STOCKING_FOLDS) {
      if (folds) material.defines!.CLOTH_STOCKING_FOLDS = 1
      else delete material.defines!.CLOTH_STOCKING_FOLDS
      material.needsUpdate = true
    }
    uniforms.g_knitVersion.value = settings.knitVersion ?? 1
    const revised = settings.knitVersion === 2
    if (revised !== !!material.defines!.CLOTH_KNIT) {
      if (revised) material.defines!.CLOTH_KNIT = 1
      else delete material.defines!.CLOTH_KNIT
      material.forceSinglePass = revised
      material.needsUpdate = true
    }
    const interlock = state.interlock && shader === 'jersey'
    if (interlock !== !!material.defines!.CLOTH_INTERLOCK) {
      if (interlock) material.defines!.CLOTH_INTERLOCK = 1
      else delete material.defines!.CLOTH_INTERLOCK
      material.needsUpdate = true
    }
    material.color.set(color)
    material.roughness = roughness
    material.metalness = metalness
    material.opacity = opacity
    uniforms.g_kind.value = shaderOptions.findIndex(([name]) => name === shader)
    bindTwill(
      material,
      uniforms.g_twill,
      (state.pleated && shader === 'woven') ||
        (state.couture && ['satin', 'woven', 'jersey', 'velvet'].includes(shader)),
      state.couture,
    )
    if (state.precompile && shader === 'wool') material.defines!.CLOTH_WOOL = 1
    else bindWool(material, uniforms.g_woolLoops, shader === 'wool')
    if (state.swatch) {
      const uri = state.swatch.fabric === shader ? textileURL(state.swatch.name) : null
      assignImage(state, 'swatch', uri)
    }
    for (const [key, field] of allFields) {
      const value =
        folds && key === 'wrinkleMap'
          ? stockingFolds
          : weave && key === 'weaveNormalMap'
            ? stockingWeave
            : (settings[key] ?? field.default)
      if (field.type === 'texture') {
        // Recompile only on slot changes, never per slider tick.
        const flag = 'CLOTH_MAP_' + key
        if (!!value !== !!material.defines![flag]) {
          if (value) material.defines![flag] = 1
          else delete material.defines![flag]
          material.needsUpdate = true
        }
        assignImage(state, key, value as string)
      } else if (field.type === 'color')
        (uniforms['g_' + key] as ColorUniform).value.set(value as T.ColorRepresentation)
      else uniforms['g_' + key].value = value
    }
  }
  uniforms.g_diagnostic.value = mode
  const settings = state.settings!
  // Keep stocking coverage and pearl shading out of ordinary programs.
  // The artist can assign either hosiery fabric to any garment.
  const hosiery = Number(settings.shader === 'hosiery' || settings.shader === 'silk')
  if (material.defines!.CLOTH_HOSIERY_SURFACE !== hosiery) {
    material.defines!.CLOTH_HOSIERY_SURFACE = hosiery
    material.needsUpdate = true
  }
  const sheer = !!hosiery || settings.shader === 'lace'
  const translucent = !mode && (sheer || settings.opacity < 1 || !!settings.opacityMap)
  const side = settings.twoSided === false ? T.FrontSide : T.DoubleSide
  if (material.transparent !== translucent || material.side !== side) {
    material.transparent = translucent
    material.side = side
    material.depthWrite = !translucent
    material.needsUpdate = true
  }
  return material
}

export function createGarmentMaterial(
  input?: GarmentMaterialInput | null,
  options: GarmentMaterialOptions = {},
): T.MeshStandardMaterial {
  const design = nightDesigns[options.type!]
  const material: GarmentMaterialWithDefines =
    design?.materialFor?.(options.region) ?? new T.MeshStandardMaterial({side: T.DoubleSide})
  material.name = options.region || 'Fabric'
  // The covered ankle can be just 0.07 mm below the knit. At long focal
  // lengths both surfaces round to the same depth. Bias only the stocking
  // by depth-buffer units, with no slope term to flare at grazing angles.
  if (options.type === 'stocking') {
    material.polygonOffset = true
    material.polygonOffsetUnits = -4
  }
  if (options.type === 'stocking' && options.region !== 'band') material.defines!.CLOTH_TEAR = 1
  material.defaultAttributeValues = {
    tearSupport: [0, 0, 0],
    occlusion: [0],
    ankleRest: [0, 0, 0],
    waleStrain: [0],
    knitMagnitude: [0],
    strain: [0],
    contact: [0],
    lift: [0],
    damage: [0],
    foot: [0],
    footBlend: [-1],
    edgeDistance: [1],
    toeClearance: [0],
    uv: [0, 0],
  }
  const couture =
    ['suntunic', 'sunveil', 'sandTop', 'sandShorts'].includes(options.type!) &&
    !['gold', 'jewel', 'snaps'].includes(options.region!)
  const interlock = couture && ['sandTop', 'sandShorts'].includes(options.type!)
  const state: GarmentMaterialState = {
    couture,
    interlock,
    pleated: !!options.pleated,
    precompile: options.precompile,
    uniforms: newUniforms(),
    images: new Map(),
  }
  const profile = surfaceProfile(options.type!, options.region!, design)
  if (profile && textileURL(profile.name)) {
    state.swatch = profile
    material.defines!.CLOTH_SWATCH = 1
    if (['flannel', 'crepe', 'denim', 'fleece', 'woven'].includes(profile.name)) material.defines!.CLOTH_BUNDLES = 1
    Object.assign(state.uniforms, {
      g_swatch: {value: null},
      g_swatchSet: {value: false},
      g_sampleProperties: {value: new T.Vector4(...profile.params)},
    })
  }
  const metal =
    (design?.regions[options.region!]?.material?.metalness ?? 0) > 0.4 &&
    ['hardware', 'eyelets', 'snaps'].includes(options.region!) &&
    options.type !== 'eyeletBelt'
  owners.set(material, state)
  if (metal) material.defines!.CLOTH_TRIM = 1
  // Three includes define order in the program key. Reserve the slot
  // before any optional maps so fabric swaps can reuse the same program.
  material.defines!.CLOTH_HOSIERY_SURFACE = 0
  material.customProgramCacheKey = () => 'exh-fabric-v1'
  material.onBeforeCompile = shader => {
    receiveSoftbox(shader)
    installFabric(shader, state.uniforms, allFields, shaderOptions)
    if (metal) installMetal(shader)
  }
  material.addEventListener('dispose', () => {
    bindTwill(material, state.uniforms.g_twill, false)
    bindWool(material, state.uniforms.g_woolLoops, false)
    for (const key of state.images.keys()) releaseImage(state, key)
    owners.delete(material)
    state.refresh = null
  })
  updateGarmentMaterial(material, input, options)
  design?.finish?.(material, options.region, options)
  return material
}
