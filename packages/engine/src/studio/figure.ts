import {createToeRefinement} from '../extremities/toe-refinement.ts'
import {createFootDetail} from '../extremities/foot-detail.ts'
import {createHandDetail, raisedFingernails} from '../extremities/hand-detail.ts'
import {syncToePlates, disposeToePlates, recolorToePlates} from '../extremities/toe-plates.ts'
import {syncFingerNails, disposeFingerNails, recolorFingerNails} from '../extremities/finger-nails.ts'
import {expand, normals} from '../math/mesh.ts'
import {contactSurface} from './contact-surface.ts'
import {knitNormals} from './base-layer.ts'
import {eyePreview} from '../portrait/eye-preview.ts'
import {hairStudio} from '../hair-studio/index.ts'
import {createStrandShadows} from '../hair-studio/strand-shadow.ts'
import * as T from 'three'
import {createPortrait} from '../portrait/index.ts'
import {createWardrobe} from '../wardrobe/index.ts'
import {createSkirt} from '../skirt/index.ts'
import {detailOff} from '../skin/detail.ts'
import {createSurface, studioLook} from './fabric.ts'
import {inheritSource} from './material-slots.ts'
import {eyeKeys} from '../portrait/eye-settings.ts'
import {lashDefaults} from '../portrait/head-properties.ts'
import {seconds} from '../platform/clock.ts'
import type {EngineRoot} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {Look} from '../types/state.ts'
import type {SurfacePreview} from '../types/stage.ts'
import type {HeadedEngine} from '../types/rig.ts'
import type {SkirtFrame} from '../types/survey.ts'
import type {EyeSample, PortraitFrame, PortraitHead} from '../types/portrait.ts'
import type {HandDetailOptions, PlateSync, SeatPatch} from '../types/hands.ts'
import type {FootDetailOptions, ToePlateSync, ToeRefineBody} from '../types/feet.ts'
import type {DefinedMaterial, FigureLook, OverrideUniforms, SplitAttribute} from '../types/studio.ts'

// The source switch gates the whole material pass, independently of
// slot assignment. Keep clothes, pose, camera and authored values unchanged.
const defaultInputs = Object.fromEntries(
  [...Object.keys(studioLook).filter(k => /^(skin|nail|lip)/.test(k)), ...eyeKeys].map(k => [
    k,
    studioLook[k as keyof typeof studioLook],
  ]),
) as Partial<Look>
export function materialView(look: FigureLook): FigureLook {
  if (inheritSource(look)) return look
  return {
    ...look,
    ...defaultInputs,
    skinSource: 'studio',
    eyeSource: 'studio',
    faceMap: null,
    lipMap: null,
    textureOverrides: false,
    creatorSkin: null,
    ...detailOff,
    creatorMakeup: null,
    creatorDental: undefined,
    creatorLashes: {...lashDefaults, bEnableGrooms: look.creatorLashes?.bEnableGrooms ?? lashDefaults.bEnableGrooms},
  }
}
// The temporary standing routine has no decoded garment group, but it
// shares the final player's presentation path. Ordinary pose edits and
// unrecorded clip playback retain the interactive update path.
export function isDynamicFrame(frame: Pick<EpicFrame, 'preview' | 'routinePreview'> | null | undefined) {
  return !!(frame?.preview || frame?.routinePreview)
}

export function updateBodyBounds(
  geometry: T.BufferGeometry,
  frame: Pick<EpicFrame, 'preview' | 'blendPreview' | 'routinePreview'>,
  editing = false,
) {
  geometry.computeBoundingBox()
  if (editing || frame.preview || frame.blendPreview) {
    geometry.boundingBox!.getBoundingSphere((geometry.boundingSphere ??= new T.Sphere()))
  } else if (frame.routinePreview && !geometry.morphAttributes.position) {
    // Keep the same tight picking sphere as computeBoundingSphere without
    // its second bounding-box scan. Body positions are packed XYZ triples.
    const sphere = (geometry.boundingSphere ??= new T.Sphere())
    const {x, y, z} = geometry.boundingBox!.getCenter(sphere.center)
    const p = geometry.attributes.position.array
    let radius2 = 0
    for (let i = 0; i < p.length; i += 3) {
      const dx = x - p[i],
        dy = y - p[i + 1],
        dz = z - p[i + 2]
      radius2 = Math.max(radius2, dx * dx + dy * dy + dz * dz)
    }
    sphere.radius = Math.sqrt(radius2)
  } else geometry.computeBoundingSphere()
}

export async function createFigure(body: EngineRoot) {
  let seatNormals: ((source: Float32Array) => Float32Array) | undefined
  const geometry = new T.BufferGeometry()
  geometry.setIndex(new T.BufferAttribute(body.triangles || body.indices, 1))
  const surface = await createSurface(body, {studio: true}),
    smoothKnit = knitNormals(body)
  // The UV baker compiles fabricGLSL separately and retains the export layer.
  ;(surface.material as T.MeshStandardMaterial & DefinedMaterial).defines.STUDIO_PREVIEW = 1
  // A viewport-only sculpt material. The fitted material stays ready for UV baking.
  const clay = new T.MeshStandardMaterial({name: 'Plain clay', color: new T.Color(0.48, 0.477, 0.485), roughness: 0.72})
  for (const [key, attr] of Object.entries(surface.attributes)) geometry.setAttribute(key, attr)
  const mesh = new T.Mesh(geometry, surface.material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = 'Fitted body'
  const group = new T.Group()
  group.add(mesh)
  const portrait = body.engine === 'epic' ? createPortrait(body, surface.uniforms.eyeClosure.value) : null
  const studio = portrait ? hairStudio(body, portrait.group) : null
  const strandShadows =
    studio && createStrandShadows(group, studio as unknown as Parameters<typeof createStrandShadows>[1], surface)
  const skirt = body.engine === 'epic' ? createSkirt(body) : null
  const wardrobe = body.engine === 'epic' ? createWardrobe(body) : null
  if (wardrobe) group.add(wardrobe.group)
  if (portrait) group.add(portrait.group)
  if (skirt) group.add(skirt.group)
  // Keep simulation, picking and sculpting on welded points. Only expand the
  // render mesh at UV seams for materials that sample the texture tiles.
  const contact = contactSurface(),
    tips = createToeRefinement(body as ToeRefineBody)
  let first = true,
    preview: ReturnType<typeof eyePreview> | null | undefined,
    current: EpicFrame | undefined,
    split: T.BufferGeometry | undefined,
    patch: SeatPatch | null | undefined,
    slotUVs = false
  function syncMapped() {
    const bodyUVs =
      (surface.uniforms as OverrideUniforms).bodyDetailMap.value &&
      mesh.material === surface.material &&
      surface.uniforms.clayMode.value === 0
    if (!(bodyUVs || surface.overrides.enabled || surface.makeup.enabled || slotUVs) || body.engine !== 'epic') {
      mesh.geometry = contact.update(geometry, patch)
      return
    }
    const indices = body.baseIndex
    if (!split) {
      split = new T.BufferGeometry()
      split.setIndex(new T.BufferAttribute(body.indices, 1))
      split.setAttribute(
        'uv',
        new T.BufferAttribute(
          Float32Array.from(body.uv, (v, i) => (i % 2 ? v : v * 0.5)),
          2,
        ),
      )
      split.userData.toWelded = indices
    }
    for (const [key, attr] of Object.entries(geometry.attributes) as [string, T.BufferAttribute][]) {
      let dst = split.attributes[key] as SplitAttribute
      const stride = attr.itemSize
      if (!dst) {
        dst = new T.BufferAttribute(
          new (attr.array.constructor as Float32ArrayConstructor)(indices.length * stride),
          stride,
          attr.normalized,
        )
        split.setAttribute(key, dst)
      } else if (dst.sourceVersion === attr.version && dst.source === attr.array) continue
      if (stride === 3) expand(attr.array, indices, dst.array as Float32Array)
      else
        for (let j = 0, k = 0; j < indices.length; j++) {
          const s = indices[j] * stride
          for (let c = 0; c < stride; c++) dst.array[k++] = attr.array[s + c]
        }
      dst.sourceVersion = attr.version
      dst.source = attr.array
      dst.needsUpdate = true
    }
    split.boundingSphere = geometry.boundingSphere
    split.boundingBox = geometry.boundingBox
    mesh.geometry = contact.update(split, patch)
  }
  function animateEyes(sample: EyeSample | null | undefined, settings?: unknown) {
    if (!sample) {
      if (!preview) return false
      preview.restore()
      preview = null
    } else {
      if (!portrait?.group.visible || !current?.head) return false
      preview ??= eyePreview(
        body as HeadedEngine,
        geometry,
        portrait,
        current as EpicFrame & {head: PortraitHead},
        settings,
      )
      preview.update(sample)
    }
    syncMapped()
    return true
  }
  function fittedNormals(source: Float32Array, tailored: unknown) {
    const normals = smoothKnit(source)
    if (!tailored || body.engine !== 'epic') return normals
    seatNormals ??= knitNormals(body, true)
    return seatNormals(normals)
  }
  function exportNormals() {
    const normal = geometry.attributes.normal as T.BufferAttribute
    if (!surface.uniforms.baseLayer.value) return normal
    return new T.BufferAttribute(fittedNormals(normal.array as Float32Array, surface.uniforms.tailored.value), 3)
  }
  function setSurface(m: SurfacePreview) {
    for (const [key, src] of [
      ['position', m.positions],
      ['normal', m.normals],
    ] as [string, Float32Array][]) {
      if (!geometry.attributes[key])
        geometry.setAttribute(key, new T.BufferAttribute(src, 3).setUsage(T.DynamicDrawUsage))
      else {
        ;(geometry.attributes[key] as T.BufferAttribute).array = src
        geometry.attributes[key].needsUpdate = true
      }
    }
  }
  function previewSurface(m: SurfacePreview) {
    surface.shadows.update(group)
    setSurface(m)
    // Partial sculpt previews have no newly posed nails or toe normals.
    if (!patch?.seated) patch = current!.refinement as SeatPatch | null | undefined
    syncMapped()
  }
  function syncDigits(m: EpicFrame, look: FigureLook) {
    syncFingerNails({body, mesh, m, look, geometry} as PlateSync)
    const plates = syncToePlates({body, mesh, m, look, geometry} as ToePlateSync)
    patch = tips.update(m, look, plates)
    if (patch?.seated) setSurface(patch.seated)
    syncMapped()
  }
  let detail: ReturnType<typeof createFootDetail> | null | undefined,
    detailKey: string | undefined,
    detailRest: ArrayLike<number> | undefined,
    detailPositions: Float32Array | undefined,
    detailNormals: Float32Array | undefined
  let hands: ReturnType<typeof createHandDetail> | null | undefined,
    handKey: string | undefined,
    handRest: Float32Array | undefined
  function update(m: EpicFrame, look: FigureLook = studioLook as FigureLook, contactOnly = false) {
    surface.uniforms.shinDefinition.value = m.shinDefinition ?? 0
    const settings = body.engine === 'epic' && look.footDetail
    const key = settings && Object.keys(settings).length ? JSON.stringify(settings) : ''
    if (key !== detailKey || (key && detailRest !== m.restPositions && !detail!.sameRest(m.restPositions))) {
      detail?.dispose()
      detailKey = key
      detail = key
        ? createFootDetail({body, mesh: {geometry}, rest: m.restPositions, settings} as FootDetailOptions)
        : null
    }
    detailRest = m.restPositions
    const skin = body.engine === 'epic' && look.handDetail
    const handSettings =
      skin && Object.keys(skin).length
        ? JSON.stringify([skin, raisedFingernails(m.digits, 'left'), raisedFingernails(m.digits, 'right')])
        : ''
    if (handKey !== handSettings) {
      hands?.dispose()
      handRest = m.restPositions
      handKey = handSettings
      hands = handSettings
        ? createHandDetail({
            body,
            mesh: {geometry},
            rest: handRest,
            settings: skin,
            digits: m.digits,
          } as HandDetailOptions)
        : null
    } else if (hands && handRest !== m.restPositions) {
      handRest = m.restPositions
      hands.rebind(handRest)
    }
    if (hands && !hands.displaced) hands.update(m)
    if (detail || hands?.displaced) {
      // Keep all sculpt, simulation and undo buffers in their authored state.
      detailPositions ??= new Float32Array(m.positions.length)
      detailNormals ??= new Float32Array(m.normals.length)
      detailPositions.set(m.positions)
      detail?.update({
        positions: detailPositions,
        digits: m.digits,
        time: seconds(),
        pressure: m.footPressure ?? (m.dynamics?.pressure as ArrayLike<number> | undefined),
        covered: look.fittedStockings || look.closedFootwear,
      })
      if (hands?.displaced) hands.update({positions: detailPositions, normal: m.normals})
      if (hands?.displaced) {
        // The hand and foot patches are disjoint. Keep authored normals
        // on the rest of the body, including simulated contact surfaces.
        detail?.shade(detailPositions, m.normals, detailNormals)
        hands.shade(detailPositions, detail ? detailNormals : m.normals, detailNormals)
      } else if (look.bodyEditing || isDynamicFrame(m)) detail!.shade(detailPositions, m.normals, detailNormals)
      else normals(detailPositions, body.triangles, detailNormals)
      m = {...m, positions: detailPositions, normals: detailNormals}
    }
    current = m
    surface.shadows.update(group)
    setSurface(m)
    updateBodyBounds(geometry, m, look.bodyEditing)
    // The face carries the age: its shape is already fitted, the skin takes its part from here.
    if (m.head?.age) look = {...look, age: m.head.age}
    look = materialView(look)
    if (contactOnly && !first && !preview) {
      syncDigits(m, look)
      return
    }
    preview = null
    const dressed = look.clothing !== false
    const sculpt = !dressed && look.shade !== 'studio'
    mesh.material = sculpt ? clay : surface.material
    const mode = look.shade === 'rig' ? 'clay' : look.shade
    const frame =
      body.engine === 'epic' ? -m.values[28] * 0.5 : (m.values as unknown as Record<string, number>).frame * 0.01
    const covered = look.showHair === false || (dressed && look.head && look.head !== 'none')
    const dirty = portrait?.update(m as PortraitFrame, {
      ...look,
      mode,
      frame,
      hair: covered ? 'none' : look.hair,
      skin: new T.Color(look.skin),
      hairColor: new T.Color(look.hairColor),
    })
    if (portrait) portrait.group.visible = mode !== 'wire'
    studio?.update(m, look, !covered && mode !== 'wire')
    // The material switch can disable the source maps. Slot selection still needs both UV tiles.
    slotUVs = look.creatorMaterials?.enabled === true
    surface.update(look, dirty || first ? portrait?.tint : null)
    syncDigits(m, look)
    if (skirt) {
      skirt.group.visible = dressed && !!look.skirt && (!look.bottom || look.bottom === 'none')
      if (skirt.group.visible)
        skirt.update(m as SkirtFrame, {
          mode,
          color: new T.Color(look.shorts),
          trim: new T.Color(look.trim),
          length: look.skirtLength * 0.01,
        })
    }
    wardrobe?.update(m, look)
    first = false
  }
  function updatePolish(look: FigureLook) {
    const view = materialView(look)
    surface.updatePolish(view)
    recolorToePlates(mesh, view)
    recolorFingerNails(mesh, view)
  }
  function dispose() {
    strandShadows?.dispose()
    tips.dispose()
    patch = null
    detail?.dispose()
    hands?.dispose()
    disposeToePlates(mesh)
    disposeFingerNails(mesh)
    group.removeFromParent()
    contact.dispose()
    split?.dispose()
    geometry.dispose()
    surface.material.dispose()
    clay.dispose()
    studio?.dispose()
    portrait?.dispose()
    skirt?.dispose()
    wardrobe?.dispose()
  }
  return {
    body,
    group,
    mesh,
    geometry,
    portrait,
    studio,
    strandShadows,
    skirt,
    wardrobe,
    surface,
    update,
    previewSurface,
    updatePolish,
    exportNormals,
    animateEyes,
    dispose,
  }
}
