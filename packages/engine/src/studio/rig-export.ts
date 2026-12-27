import {remapSkin} from '../rig/game.ts'
import {portableTangents, shapeNormals} from '../rig/surface.ts'
import {neutralStockings, stockingBinder, visibleGarments, garmentReport, isFittedStocking} from '../rig/garments.ts'
import {bakeDental} from '../portrait/head-material.ts'
import {portableNailFilm} from '../extremities/finger-nail-film.ts'
import * as T from 'three'
import {applySkin4} from '../math/mesh.ts'
import {exportGeometry, bakeOutfit} from './bake.ts'
import {readyGarmentMaps} from '../clothing/shader.ts'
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
import {templates} from '../clothing/definitions.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {SparseSkin} from '../types/geometry.ts'
import type {GarmentItem} from '../types/state.ts'
import type {Stage} from '../types/stage.ts'
import type {ExpressionShape, GarmentOwner, HeadedEngine, RigAssembly, RigFrame} from '../types/rig.ts'
import type {ExportObject, GameGlbOptions, GameLevel, GlbOptions, GlbRig, PosedFrame} from '../types/studio.ts'

// Transform each world-space bind into a local transform without assuming
// storage order. The exported pose is the bind pose, preserving sculpt and
// nonlinear contact corrections already evaluated on the visible surface.
export function posedRig(b: Pick<EpicEngine, 'jointNames' | 'parents'>, m: PosedFrame) {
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
export function skinSurface(g: T.BufferGeometry, b: EpicEngine, m: {skin?: SparseSkin | null}): void {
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
  game = false,
  thinBeard?: (geometry: T.BufferGeometry) => void,
  /** Take the outfit as it is fitted to the exported A-pose, instead of leaving cloth out of a neutral rig. */
  dressed = game,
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
  if (rigged) skinSurface(g, b, m)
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
    fabrics = garmentMaterials({weave: dressed})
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
    // Neutral garments are rebuilt separately on the fitted identity. A dressed export
    // keeps the outfit, which `stage.update` has fitted to the exported A-pose.
    const joint = obj.userData.jewelryJoint
    const worn = garment && (obj.knitItem ?? items.find(item => item.id === garment.id))
    if (garment && assembly && !joint && (!dressed || (worn && isFittedStocking(worn)))) return
    const geometry = obj.geometry.clone()
    geometry.applyMatrix4(new T.Matrix4().multiplyMatrices(local, obj.matrixWorld))
    geometries.push(geometry)
    if (obj.name === 'Beard hairs') thinBeard?.(geometry)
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
        // Glasses, a hat or a collar belong to the head, not to the muscles of the face below them.
        if (dressed && assembly) wearOnBody(geometry, bones, b.jointNames.length)
        if (worn && isFittedStocking(worn)) {
          if (!obj.knitShell)
            throw Error('Missing committed surface for “' + name + '”. Reopen this garment before exporting.')
          mat = fabrics.knit(mat, geometry, {resolution, name, shell: obj.knitShell, item: worn})
        } else {
          garmentCoverage(geometry, mat)
          mat = fabrics.portable(mat, geometry)
          if (dressed && [mat].flat().some(m => (m as T.MeshStandardMaterial).normalMap)) portableTangents(geometry)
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
      neutralStockings(b, m, items, (item, obj, shell, inactiveMarks) => {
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
    const garments = garmentReport(
      items,
      owners,
      assembly?.multi ? 'multi' : dressed ? 'game' : assembly ? 'neutral' : 'posed',
    )
    return {out, garments, dispose}
  } catch (error) {
    dispose()
    throw error
  }
}
async function encode(
  out: T.Object3D,
  state: GlbOptions['state'],
  animations: T.AnimationClip[] = [],
  game = false,
): Promise<Uint8Array> {
  const {GLTFExporter} = await import('three/addons/exporters/GLTFExporter.js')
  const credits = state ? [...epicExportNotice, ...lipDetailNotice] : lipDetailNotice
  const exporter = new GLTFExporter()
  exporter.register(writer => ({
    beforeParse() {
      // @ts-expect-error GLTFWriter's types omit its `json` document
      writer.json.asset.copyright = credits.join('\n').trim()
    },
  }))
  if (game) exporter.register(writer => engineNames(out, writer as unknown as {json: ExportJson}))
  return new Uint8Array(
    (await exporter.parseAsync(out, {binary: true, onlyVisible: true, trs: true, animations})) as ArrayBuffer,
  )
}
export async function glb(
  stage: Stage,
  title: string,
  resolution: number,
  rig: GlbRig | null | undefined,
  {state = rig?.state, onGarments}: GlbOptions = {},
): Promise<Uint8Array> {
  await stage.figure.surface.library.ready()
  await readyGarmentMaps(stage.figure.group)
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
  const optimize = rig && (await import('../rig/optimize.ts'))
  await optimize?.simplifierReady
  const {out, garments, dispose} = await withTearPixels(items, () =>
    prepare(stage, title, resolution, true, assembly, rig?.shapes, items, false, optimize?.thinBeard, !!rig?.clips),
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
      if (rig.clips?.length) {
        const {clipTracks, sampleClips} = await import('../rig/clips.ts')
        const sampled = await sampleClips(assembly!, b, m, rig.state, rig.clips, assembly!.bones, (f, n) =>
          rig.progress?.('Sampling motion · ' + (f + 1) + ' / ' + n),
        )
        const {lift} = await standDressed(out, assembly!.skeleton, items)
        animations.push(...clipTracks(sampled, assembly!.bones, {lift}))
      }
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
    const bytes = await encode(out, state, animations)
    if (!rig) return bytes
    const {compactGlb} = await import('../rig/sparse.ts')
    return compactGlb(bytes)
  } finally {
    dispose()
  }
}
/** Hand the influence of facial joints on a garment to the body joint they hang from. */
function wearOnBody(geometry: T.BufferGeometry, bones: T.Bone[], bodyJoints: number) {
  const index = new Map(bones.map((bone, i) => [bone as T.Object3D, i]))
  remapSkin(
    geometry,
    bones.map((bone, i) => {
      let at = i
      for (let up: T.Object3D | null = bone; up && at >= bodyJoints; up = up.parent) at = index.get(up) ?? at
      return at
    }),
  )
}

function faces(out: T.Object3D): T.Mesh[] {
  const found: T.Mesh[] = []
  out.traverse(object => {
    if ((object as T.Mesh).geometry?.morphAttributes.position?.length) found.push(object as T.Mesh)
  })
  return found
}
interface ExportJson {
  nodes: {skin?: number}[]
  skins?: {joints: number[]}[]
}
// Engines make assets out of meshes, materials and skins. Name the first two after what they are,
// and share one skin, or an importer builds a skeletal mesh for every garment.
function engineNames(out: T.Object3D, writer: {json: ExportJson}) {
  const names = new Map<T.Material, string>(),
    taken = new Set<string>()
  out.traverse(object => {
    const {isMesh, material, name} = object as T.Mesh
    if (!isMesh) return
    const list = [material].flat()
    for (const m of list) {
      if (names.has(m)) continue
      const own = list.length > 1 && m.name && m.name !== name ? name + ' ' + m.name : name
      let unique = own
      for (let n = 2; taken.has(unique); n++) unique = own + ' ' + n
      taken.add(unique)
      names.set(m, unique)
    }
  })
  return {
    writeMesh(mesh: T.Mesh, definition: {name?: string}) {
      definition.name = mesh.name
    },
    async writeMaterialAsync(material: T.Material, definition: {name?: string}) {
      definition.name = names.get(material) ?? material.name
    },
    afterParse() {
      const {nodes, skins = []} = writer.json
      const same = skins.every(({joints}) => joints.join() === skins[0].joints.join())
      if (skins.length < 2 || !same) return
      for (const node of nodes) if (node.skin !== undefined) node.skin = 0
      skins.length = 1
    },
  }
}
// Vertex data of the live cloth and brow shaders. Engines import it as unknown channels.
const standardAttributes = new Set(['position', 'normal', 'tangent', 'uv', 'color', 'skinIndex', 'skinWeight'])
function engineAttributes(out: T.Object3D): void {
  out.traverse(object => {
    const {geometry} = object as T.Mesh
    if (geometry)
      for (const name of Object.keys(geometry.attributes))
        if (!standardAttributes.has(name)) geometry.deleteAttribute(name)
  })
}
/**
 * The body, then its clothes from the inside out. The wardrobe lists the outermost first. Jewelry and
 * glasses are left out: skin that gives way under them would show a dent.
 */
function clothLayers(out: T.Object3D, items: GarmentItem[]): T.BufferGeometry[] {
  const clothes = items.filter(({type}) => templates[type]?.surface !== 'jewelry')
  const order = new Map(clothes.map(({id}, i) => [id, clothes.length - i]))
  const layers: {rank: number; geometry: T.BufferGeometry}[] = []
  for (const {name, userData, geometry} of out.children as T.Mesh[]) {
    const rank = name === 'Fitted body' ? 0 : order.get(userData.exhumanGarment?.id)
    if (geometry && rank !== undefined) layers.push({rank, geometry})
  }
  return layers.sort((a, b) => a.rank - b.rank).map(({geometry}) => geometry)
}

/** The body and the clothes of an export scene, jewelry and glasses aside. */
function wornMeshes(out: T.Object3D, items: GarmentItem[]) {
  const meshes = out.children as T.Mesh[]
  const shoes = new Set(items.filter(({type}) => templates[type]?.slot === 'feet').map(({id}) => id))
  return {
    body: meshes.find(({name}) => name === 'Fitted body')!.geometry,
    clothes: meshes.filter(
      ({userData}) => userData.exhumanGarment && templates[userData.exhumanGarment.type]?.surface !== 'jewelry',
    ),
    isShoe: (mesh: T.Mesh) => shoes.has(mesh.userData.exhumanGarment.id),
  }
}

/** Stand a dressed character on its soles and, unless `fullBody`, leave out the skin its clothes hide. */
async function standDressed(out: T.Object3D, skeleton: T.Skeleton, items: GarmentItem[], fullBody = false) {
  const [{standOnGround}, {closeReach, shoeReach, visibleSkin}, {rebuild}] = await Promise.all([
    import('../rig/game-mesh.ts'),
    import('../rig/hidden-skin.ts'),
    import('../rig/optimize.ts'),
  ])
  const {body, clothes, isShoe} = wornMeshes(out, items)
  const feet = clothes.filter(isShoe).map(({geometry}) => geometry)
  const lift = standOnGround(out, skeleton, feet.length ? feet : [body])
  const skin = fullBody
    ? null
    : visibleSkin(
        body,
        clothes.map(mesh => ({
          geometry: mesh.geometry,
          material: mesh.material,
          reach: isShoe(mesh) ? shoeReach : closeReach,
        })),
      )
  const hiddenSkin = skin ? (body.index!.count - skin.length) / 3 : 0
  if (skin) rebuild(body, [{indices: skin}])
  return {lift, hiddenSkin}
}

/**
 * The fitted A-pose with its outfit on a humanoid skeleton, once per level of detail. Every level
 * is simplified from the full mesh, so errors do not add up from one level to the next.
 */
export async function gameGlbs(
  stage: Stage,
  title: string,
  resolution: number,
  {state, shapes, progress}: Pick<GlbRig, 'state' | 'shapes' | 'progress'>,
  {
    lods,
    onGarments,
    fullBody = false,
    hair = 'layered',
    faceHair = 'cards',
    textures = 'jpeg',
    clips = [],
    ...skeleton
  }: GameGlbOptions,
): Promise<GameLevel[]> {
  const [
    {joinRig},
    {gameBones, reduceGameRig, skinRigidParts},
    {fitTextures},
    {levelsOf, thinBeard, thinGarment, simplifierReady},
    {layerGaps},
    {compactGlb},
    {packSkin, quietExpressions, splitExpressions},
    {colorsInVertices, gameHair, gameTextures, mergeMaterials},
    {replaceFaceHair},
  ] = await Promise.all([
    import('../rig/combined.ts'),
    import('../rig/game.ts'),
    import('../rig/fit-textures.ts'),
    import('../rig/optimize.ts'),
    import('../rig/layers.ts'),
    import('../rig/sparse.ts'),
    import('../rig/game-mesh.ts'),
    import('../rig/game-materials.ts'),
    import('../rig/solid-face-hair.ts'),
  ])
  await stage.figure.surface.library.ready()
  await readyGarmentMaps(stage.figure.group)
  const b = stage.figure.body as HeadedEngine,
    m = stage.model as RigFrame
  const assembly = joinRig(posedRig(b, m), b, m, state.head)
  await progress?.('Baking materials…')
  const items = visibleGarments(state)
  await simplifierReady
  const {out, garments, dispose} = await withTearPixels(items, () =>
    prepare(stage, title, resolution, true, assembly, shapes, items, true, thinBeard),
  )
  const temporary: {dispose(): void}[] = [fitTextures(out, resolution)]
  try {
    const {body, clothes} = wornMeshes(out, items)
    out.userData.exhuman = {version: 1, units: 'metres', bind: 'A', maxInfluences: 4, shapes: shapes?.length ?? 0}
    const {clipTracks, expressionWeights, sampleClips} = await import('../rig/clips.ts')
    const kept = gameBones(assembly.bones, skeleton)
    const sampled = clips.length
      ? await sampleClips(assembly, b, m, state, clips, kept, (f, n) =>
          progress?.('Sampling motion · ' + (f + 1) + ' / ' + n),
        )
      : []
    reduceGameRig(out, assembly, skeleton)
    // Clothes took their four strongest joints from the full rig, which merge into other bones than those
    // of the skin below. Take the weights of the reduced skin instead, so that both bend alike.
    const follow = garmentBinder(body)
    for (const mesh of clothes) if (mesh.geometry.attributes.skinWeight) follow(mesh.geometry)
    skinRigidParts(out, assembly.skeleton)
    const {lift, hiddenSkin} = await standDressed(out, assembly.skeleton, items, fullBody)
    if (faceHair !== 'cards') {
      const lashes = stage.figure.group.getObjectByName('Articulated lashes')
      temporary.push(replaceFaceHair(out, {mode: faceHair, upperLashes: lashes?.userData.upperLashes}))
    }
    quietExpressions(out)
    const drift = Math.max(
      0,
      ...clothes.map(({geometry}) => thinGarment(geometry)),
      ...(out.children as T.Mesh[])
        .filter(({name}) => name === 'Hair shell')
        .map(({geometry}) => thinGarment(geometry)),
    )
    temporary.push(
      gameHair(out, 'Baked hair cards', hair),
      textures === 'none' ? colorsInVertices(out) : gameTextures(out, textures),
    )
    Object.assign(out.userData.exhuman, {lift, hiddenSkin, hair, faceHair})
    if (garments.included.length || garments.omitted.length) out.userData.exhumanGarments = garments
    onGarments?.(garments)
    engineAttributes(out)
    const {show, restore} = await levelsOf(out, {gaps: layerGaps(clothLayers(out, items)), drift})
    const {poses} = await import('../rig/morphs.ts')
    const names = poses.map(({name}) => name),
      weigh = sampled.length && shapes?.length ? expressionWeights(b.head.rawControls, poses) : undefined
    const levels: GameLevel[] = []
    for (const [level, target] of lods.entries()) {
      await progress?.('Writing LOD ' + level + '…')
      const stats = show(target)
      // Without pictures a material is only a colour to replace, so every part keeps its own.
      const unmerge = textures === 'none' ? () => {} : mergeMaterials(out)
      packSkin(out)
      const join = splitExpressions(out, 'Fitted body')
      try {
        out.userData.exhuman.lod = {level, ...stats}
        const animations = level ? [] : clipTracks(sampled, kept, {lift, faces: faces(out), weigh, names})
        levels.push({bytes: compactGlb(await encode(out, state, animations, true)), ...stats})
      } finally {
        join()
        unmerge()
        restore()
      }
    }
    return levels
  } finally {
    for (const thing of temporary) thing.dispose()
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
