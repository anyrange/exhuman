import {portableTangents, shapeNormals} from '../rig/surface.ts'
import {neutralStockings, stockingBinder, visibleGarments, garmentReport, isFittedStocking} from '../rig/garments.ts'
import {bakeDental} from '../portrait/head-material.ts'
import {portableNailFilm} from '../extremities/finger-nail-film.ts'
import * as T from 'three'
import {applySkin4} from '../math/mesh.ts'
import {exportGeometry, bakeOutfit} from './bake.ts'
import {withTearPixels} from '../clothing/tear-render.ts'
import {epicExportNotice, lipDetailNotice} from '../app/export-notice.ts'
import {
  garmentBinder,
  garmentCoverage,
  garmentMaterials,
  garmentOwner,
  garmentName,
  compactGarment,
  refineExportSurface,
} from '../clothing/export.ts'
import type {EngineRoot, EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {SparseSkin} from '../types/geometry.ts'
import type {GarmentItem} from '../types/state.ts'
import type {Stage} from '../types/stage.ts'
import type {ExpressionShape, GarmentOwner, HeadedEngine, RigAssembly, RigFrame} from '../types/rig.ts'
import type {ExportObject, GlbOptions, GlbRig, PosedFrame} from '../types/studio.ts'

// Transform each world-space bind into a local transform without assuming
// storage order. The exported pose is the bind pose, preserving sculpt and
// nonlinear contact corrections already evaluated on the visible surface.
export function posedRig(b: Pick<EngineRoot, 'jointNames' | 'parents'>, m: PosedFrame) {
  const root = new T.Group()
  root.name = 'Skeleton'
  const rest = b.jointNames.map((name: string, i: number) =>
    new T.Matrix4().compose(
      new T.Vector3().fromArray(m.joints, 3 * i),
      new T.Quaternion().fromArray(m.rotations, i * 4).normalize(),
      new T.Vector3().setScalar(m.scales?.[i] || 1),
    ),
  )
  const bones = b.jointNames.map((name: string) => Object.assign(new T.Bone(), {name}))
  for (let i = 0; i < bones.length; i++) {
    const parent = b.parents[i],
      bone = bones[i]
    const local = parent < 0 ? rest[i] : rest[parent].clone().invert().multiply(rest[i])
    local.decompose(bone.position, bone.quaternion, bone.scale)
    ;(parent < 0 ? root : bones[parent]).add(bone)
  }
  root.updateMatrixWorld(true)
  return {root, bones, skeleton: new T.Skeleton(bones)}
}
export function skinSurface(g: T.BufferGeometry, b: EngineRoot, m: {skin?: SparseSkin | null}): void {
  let skinIndices: Uint16Array, skinWeights: Float32Array
  if (m.skin) ({skinIndices, skinWeights} = applySkin4({...m.skin, baseIndex: b.baseIndex}))
  else {
    skinIndices = new Uint16Array(b.baseIndex.length * 4)
    skinWeights = new Float32Array(skinIndices.length)
    for (let i = 0; i < b.baseIndex.length; i++)
      for (let j = 0; j < 4; j++) {
        skinIndices[i * 4 + j] = b.skinIndices[b.baseIndex[i] * 4 + j]
        skinWeights[i * 4 + j] = b.skinWeights[b.baseIndex[i] * 4 + j]
      }
  }
  for (let k = 0; k < skinIndices.length; k += 4) {
    let sum = 0
    for (let j = 0; j < 4; j++) sum += skinWeights[k + j]
    if (!(sum > 0)) throw Error('A vertex has no valid skin influences')
    for (let j = 0; j < 4; j++) skinWeights[k + j] /= sum
  }
  g.setAttribute('skinIndex', new T.BufferAttribute(skinIndices, 4))
  g.setAttribute('skinWeight', new T.BufferAttribute(skinWeights, 4))
}
function prepare(
  stage: Stage,
  title: string,
  resolution: number | null,
  rigged: boolean,
  assembly?: RigAssembly,
  shapes?: ExpressionShape[] | null,
  items: GarmentItem[] = [],
) {
  const figure = stage.figure,
    b = figure.body,
    m = stage.model!
  const out = new T.Group()
  out.name = title
  const {root, bones, skeleton} = assembly ?? posedRig(b, m)
  if (rigged) out.add(root)
  const g = exportGeometry(figure)
  const material = rigged
    ? (bakeOutfit(stage, g, resolution!) as T.MeshStandardMaterial)
    : new T.MeshStandardMaterial({name: 'Body'})
  if (rigged) skinSurface(g, b, m as EpicFrame)
  if (!assembly && m.refinement) refineExportSurface(g, m.refinement)
  const bind = (geometry: T.BufferGeometry, mat: T.Material | T.Material[], name: string, garment = false) => {
    // Only known body parts participate in name-based face and shape layouts.
    if (!garment) {
      assembly?.skin(geometry, name, shapes)
      assembly?.multi?.apply(geometry, name)
      if (assembly && (mat as T.MeshStandardMaterial).normalMap) portableTangents(geometry)
      if (shapes && name === 'Fitted body') shapeNormals(geometry, b, m)
    }
    const mesh = rigged && geometry.attributes.skinWeight ? new T.SkinnedMesh(geometry, mat) : new T.Mesh(geometry, mat)
    mesh.name = name
    out.add(mesh)
    if ((mesh as T.SkinnedMesh).isSkinnedMesh) {
      ;(mesh as T.SkinnedMesh).bind(skeleton, new T.Matrix4())
      if (!assembly?.multi || !assembly.mapping.has(name)) (mesh as T.SkinnedMesh).normalizeSkinWeights()
      // Some cloth palettes pad a short row by repeating an existing joint
      // with weight zero. glTF reserves joint zero for unused components.
      const {skinIndex, skinWeight} = geometry.attributes
      for (let i = 0; i < skinIndex.array.length; i++) if (!skinWeight.array[i]) skinIndex.array[i] = 0
    }
    return mesh
  }
  const origin = figure.group,
    local = new T.Matrix4(),
    owners: GarmentOwner[] = []
  const head = bones[b.jointNames.indexOf('head')]
  const geometries = [g],
    baked: {dispose(): void}[] = [],
    fabrics = garmentMaterials()
  let bindSnapshot: ((geometry: T.BufferGeometry) => void) | undefined, cuticle: T.Material | undefined
  function addGarment(
    geometry: T.BufferGeometry,
    mat: T.Material | T.Material[],
    owner: Pick<GarmentItem, 'id' | 'type' | 'name'>,
    name: string,
    inactiveMarks = 0,
  ) {
    const mesh = bind(geometry, mat, name, true)
    const {id, type} = owner
    mesh.userData.exhumanGarment = {id, type, name: owner.name, snapshot: !assembly}
    if (inactiveMarks) mesh.userData.exhumanGarment.inactiveMarks = inactiveMarks
    owners.push(mesh.userData.exhumanGarment)
    return mesh
  }
  function accessory(obj: ExportObject): void {
    if (!obj.isMesh || obj === figure.mesh || obj.userData.eyePreview) return
    const garment = garmentOwner(obj, origin)
    // Neutral garments are rebuilt separately on the fitted identity.
    const joint = obj.userData.jewelryJoint
    if (garment && assembly && !joint) return
    const geometry = obj.geometry.clone()
    geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(local, obj.matrixWorld))
    geometries.push(geometry)
    if (garment) {
      if (!compactGarment(geometry)) return
      const name = garmentName(garment, obj)
      // Rigid pieces belong entirely to their chosen bone. Nearest-skin
      // weights would blend in a neighbouring finger on a closed hand.
      if (joint) {
        const piece = addGarment(geometry, obj.material, garment, name)
        if (rigged) bones[b.jointNames.indexOf(joint)].attach(piece)
        return
      }
      let mat = obj.material
      if (rigged) {
        bindSnapshot ??= garmentBinder(g)
        bindSnapshot(geometry)
        const item = obj.knitItem ?? items.find(item => item.id === garment.id)
        if (item && isFittedStocking(item)) {
          if (!obj.knitShell)
            throw Error('Missing committed surface for “' + name + '”. Reopen this garment before exporting.')
          mat = fabrics.knit(mat, geometry, {resolution, name, shell: obj.knitShell, item})
        } else {
          garmentCoverage(geometry, mat)
          mat = fabrics.portable(mat, geometry)
        }
      }
      addGarment(geometry, mat, garment, name)
      return
    }
    // Rigid nail plates follow the last phalanx in the exported skeleton.
    // Keep their two material groups out of the facial accessory binder.
    const plateJoint = obj.userData.toeJoint ?? obj.userData.fingerJoint
    if (plateJoint) {
      const enamel =
        rigged && obj.userData.fingerJoint && portableNailFilm(geometry, (obj.material as T.MeshPhysicalMaterial[])[0])
      if (enamel) {
        baked.push(enamel)
        // The studio can show the actual skin beneath the outer fold.
        // Keep a single opaque cuticle material on the portable rig.
        if (!cuticle) {
          cuticle = (obj.material as T.Material[])[1].clone()
          cuticle.transparent = false
          baked.push(cuticle)
        }
      }
      const plate = new T.Mesh(geometry, enamel ? [enamel, cuticle!] : obj.material)
      plate.name = obj.name
      out.add(plate)
      if (rigged) bones[b.jointNames.indexOf(plateJoint)].attach(plate)
      return
    }
    const dental = rigged && bakeDental(stage.renderer, obj.material as T.MeshPhysicalMaterial, resolution!)
    if (dental) baked.push(dental)
    const mesh = bind(
      geometry,
      (dental as {mat?: T.MeshStandardMaterial})?.mat ?? obj.material,
      obj.name || 'Accessory',
    )
    if (rigged && head && !(mesh as T.SkinnedMesh).isSkinnedMesh) head.attach(mesh)
  }
  function dispose() {
    fabrics.dispose()
    for (const geometry of geometries) geometry.dispose()
    for (const layer of baked) layer.dispose()
    for (const texture of new Set([material.map, material.roughnessMap, material.normalMap])) texture?.dispose()
    material.dispose()
    skeleton.dispose()
  }
  try {
    bind(g, material, 'Fitted body')
    origin.updateMatrixWorld(true)
    local.copy(origin.matrixWorld).invert()
    origin.traverseVisible(accessory as (object: T.Object3D) => void)
    if (assembly && !assembly.multi) {
      let bindStocking
      neutralStockings(b as EpicEngine, m, items, (item, obj, shell, inactiveMarks) => {
        const geometry = shell.geometry!.clone(),
          name = garmentName(item, obj)
        geometries.push(geometry)
        if (!compactGarment(geometry)) throw Error('The stocking has no remaining faces.')
        bindStocking ??= stockingBinder(b, g, bones.length)
        bindStocking(geometry, shell)
        const mat = fabrics.knit((obj as T.Mesh).material, geometry, {resolution, name, shell, item})
        addGarment(geometry, mat, item, name, inactiveMarks)
      })
    }
    out.updateMatrixWorld(true)
    const garments = garmentReport(items, owners, assembly?.multi ? 'multi' : assembly ? 'neutral' : 'posed')
    return {out, garments, dispose}
  } catch (error) {
    dispose()
    throw error
  }
}
export async function glb(
  stage: Stage,
  title: string,
  resolution: number,
  rig: GlbRig | null | undefined,
  {state = rig?.state, onGarments}: GlbOptions = {},
): Promise<Uint8Array> {
  await stage.figure.surface.library.ready()
  const {GLTFExporter} = await import('three/addons/exporters/GLTFExporter.js')
  let assembly: RigAssembly | undefined, stats: {changed: number} | undefined
  const b = stage.figure.body as HeadedEngine,
    m = stage.model as RigFrame
  if (rig) {
    const [{joinRig}, {reduceWeights}] = await Promise.all([import('../rig/combined.ts'), import('../rig/reduce.ts')])
    assembly = joinRig(posedRig(b, m), b, m, rig.state.head)
    if (rig.multi) {
      const {multiWeightLayout} = await import('../rig/multi.ts')
      assembly.multi = multiWeightLayout(assembly, b, m)
      stats = {changed: 0}
    } else {
      const {bodyMotionBasis, motionMetric} = await import('../rig/body-fit.ts')
      await rig.progress?.('Reading motion samples…')
      const basis = await bodyMotionBasis(b, m, rig.state, t =>
        rig.progress?.('Sampling body motion · ' + Math.round(t * 100) + '%'),
      )
      const metric = motionMetric(assembly, m, basis)
      const body = await metric.body(t => rig.progress?.('Fitting body weights · ' + Math.round(t * 100) + '%'))
      stats = await reduceWeights(assembly, b, m, rig.state.head, {
        metric,
        progress: t => rig.progress?.('Fitting facial weights · ' + Math.round(t * 100) + '%'),
      })
      stats.changed += body
    }
    await rig.progress?.('Baking materials…')
  }
  const items = visibleGarments(state)
  const {out, garments, dispose} = await withTearPixels(items, () =>
    prepare(stage, title, resolution, true, assembly, rig?.shapes, items),
  )
  try {
    const animations: T.AnimationClip[] = []
    if (rig) {
      const {animation, shapeReel} = await import('../rig/animation.ts')
      if (rig.motion)
        animations.push(
          await animation(assembly!, b, m, rig.state, rig.motion, (f, n) =>
            rig.progress?.('Sampling motion · ' + (f + 1) + ' / ' + n),
          ),
        )
      if (rig.reel && rig.shapes?.length) animations.push(shapeReel(out))
      out.userData.exhuman = {
        version: 1,
        units: 'metres',
        bind: 'A',
        ...assembly!.stats,
        optimized: stats!.changed,
        maxInfluences: assembly!.multi?.maximum || 4,
        weightSets: assembly!.multi?.sets || 1,
        shapes: rig.shapes?.length || 0,
        shapeSource: 'UE 5.9 MetaHuman ARKit poses on fitted neutral face',
        limitations: [
          'Local calibration',
          'No independent Mouth Close pose',
          'No tongueRoll channel',
          'Use joint motion and expression shapes separately',
        ],
      }
      await rig.progress?.('Writing animation rig…')
    }
    if (garments.included.length || garments.omitted.length) out.userData.exhumanGarments = garments
    onGarments?.(garments)
    const credits = state?.engine === 'epic' ? [...epicExportNotice, ...lipDetailNotice] : lipDetailNotice
    const exporter = new GLTFExporter()
    exporter.register(writer => ({
      beforeParse() {
        // @ts-expect-error GLTFWriter's types omit its `json` document
        writer.json.asset.copyright = credits.join('\n').trim()
      },
    }))
    const bytes = new Uint8Array(
      (await exporter.parseAsync(out, {binary: true, onlyVisible: true, trs: true, animations})) as ArrayBuffer,
    )
    if (!rig) return bytes
    const {compactGlb} = await import('../rig/sparse.ts')
    return compactGlb(bytes)
  } finally {
    dispose()
  }
}
export async function obj(stage: Stage, title: string): Promise<string> {
  const {OBJExporter} = await import('three/addons/exporters/OBJExporter.js')
  const {out, dispose} = prepare(stage, title, null, false)
  try {
    return new OBJExporter().parse(out)
  } finally {
    dispose()
  }
}
