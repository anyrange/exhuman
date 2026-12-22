import {BufferGeometry, BufferAttribute, Mesh} from 'three'
import type {Material} from 'three'
import {releaseStitches} from './fitted-patch.ts'
import {stockingDetail} from './stocking-pack.ts'
import {
  growDamage,
  growPattern,
  pickDamage,
  projectDamage,
  repairDamage,
  releaseDamageChart,
  tearValue,
} from './knit-damage.ts'
import {committedMarks, createDamageTest} from './damage-test.ts'
import {supportsTool} from './definitions.ts'
import type {GarmentItem} from '../types/state.ts'
import type {DamageBakeOwner, DamageMark} from '../types/damage.ts'
import type {
  DamageHandleInput,
  DamageRun,
  FittedHandle,
  FittedShell,
  KnitDamageTest,
  KnitSurface,
} from '../types/knit.ts'

const grow = stockingDetail ? growPattern : growDamage

// Resolve all consumers from one set of projected, side-specific marks.
// Keep the uncut faces for repair picking and for other layers' collision.
export function knitSurface(): KnitSurface {
  let shell: FittedShell | null | undefined,
    item: GarmentItem | undefined,
    test: KnitDamageTest | null | undefined = createDamageTest(),
    base: readonly DamageMark[] | undefined,
    revision: number | undefined,
    profile: string | undefined,
    proxy: Mesh<BufferGeometry, Material[]> | null | undefined,
    preview: {grip: FittedHandle; marks: readonly DamageMark[]; run?: DamageRun} | null | undefined
  let runs: DamageRun[] = [],
    inactive: number[] = [],
    suspended = false
  const current = () => test?.marks ?? base!
  // These indices accelerate editing only. Projection and rendering need
  // just the resolved marks and attributes after a test is committed.
  function releaseTools() {
    proxy?.geometry.dispose()
    proxy = null
    releaseDamageChart(shell)
    releaseStitches(shell)
  }
  function dispose() {
    releaseTools()
    preview = shell = null
    runs = inactive = []
  }
  function repairMesh(mesh: Mesh<BufferGeometry, Material[]>) {
    if (!shell || !runs.length) return
    if (!proxy) {
      const geom = new BufferGeometry()
      geom.setAttribute('position', shell.geometry.attributes.position)
      geom.setIndex(new BufferAttribute(shell.restFaces, 1))
      for (const {start, count, materialIndex} of shell.geometry.groups) geom.addGroup(start, count, materialIndex)
      proxy = new Mesh(geom, mesh.material)
    }
    proxy.geometry.boundingSphere = shell.geometry.boundingSphere
    proxy.geometry.boundingBox = shell.geometry.boundingBox
    proxy.matrixWorld.copy(mesh.matrixWorld)
    return proxy
  }
  function project() {
    revision = test?.revision
    suspended = !!test && !test.compatible(item as DamageBakeOwner)
    let result = projectDamage(shell!, suspended ? base : (preview?.marks ?? current()))
    // Do not silently apply an incompatible draft to a shorter cut. Already
    // committed marks outside the new cut are retained in the file.
    if (test?.dirty && !suspended && result.inactive.length) {
      const dormant = projectDamage(shell!, base)
      if (result.inactive.some(id => !dormant.inactive.includes(id))) {
        suspended = true
        result = dormant
      }
    }
    runs = result.runs
    shell!.tearRuns = runs
    inactive = result.inactive
    const {
      ref,
      attrs: {damage},
    } = shell!
    damage.fill(0)
    const patterned = runs.some(r => r.pattern)
    shell!.legacyDamage = patterned ? (shell!.legacyDamage ?? new Float32Array(damage.length)) : null
    shell!.legacyDamage?.fill(0)
    // The fine filaments crossing a patterned opening still need their
    // supporting triangles. Separate contact loss from topology changes.
    shell!.cutDamage = item!.damageProfile === 'staged' && patterned ? shell!.legacyDamage : damage
    const {geometry, baseVertex} = shell!
    if (patterned && !geometry.attributes.tearSupport) {
      geometry.setAttribute('tearSupport', new BufferAttribute(new Float32Array(3 * baseVertex.length), 3))
    }
    const support = geometry.attributes.tearSupport as BufferAttribute | undefined
    support?.array.fill(0)
    for (const run of runs) {
      run.preview = preview?.marks.some(m => m.id === run.id && m.kind === 'run' && !current().includes(m)) ?? false
      for (const i of run.vertices!) {
        const k = i * 3
        const level = tearValue(run, ref[k], ref[k + 1], ref[k + 2], i)
        damage[i] = Math.max(damage[i], level)
        if (run.pattern) support!.array[k + 1] = 1
        else if (shell!.legacyDamage) shell!.legacyDamage[i] = Math.max(shell!.legacyDamage[i], level)
      }
    }
    if (support) {
      for (let i = 0; i < baseVertex.length; i++) {
        const a = baseVertex[i]
        if (shell!.legacyDamage) shell!.legacyDamage[i] = shell!.legacyDamage[a]
        support.array[3 * i] = shell!.legacyDamage?.[a] ?? 0
        support.array[3 * i + 1] = support.array[3 * a + 1]
        support.array[3 * i + 2] = Math.sign(ref[3 * a])
      }
      support.needsUpdate = true
    }
  }
  function sync(surface: FittedShell, next: GarmentItem, session: KnitDamageTest | null | undefined = test) {
    const changed =
      profile !== next.damageProfile ||
      shell !== surface ||
      test !== session ||
      revision !== session?.revision ||
      base !== committedMarks(next as DamageBakeOwner)
    item = next
    profile = next.damageProfile
    if (!changed) return false
    if (shell !== surface) dispose()
    shell = surface
    const switched = test !== session || base !== committedMarks(item as DamageBakeOwner)
    test = session
    base = committedMarks(item as DamageBakeOwner)
    preview = null
    project()
    if (switched && !test?.dirty) releaseTools()
    return true
  }
  function eligible(h: DamageHandleInput | null) {
    return test && !suspended && supportsTool(item, 'tear', h!.region) && item!.regions[h!.region]?.damage.enabled
  }
  function amend(marks: readonly DamageMark[]) {
    if (!test || suspended || marks === current() || !test.apply(item as DamageBakeOwner, marks)) return false
    preview = null
    project()
    return true
  }
  function showProgress(h: FittedHandle | null, progress: number) {
    if (progress <= 0.45 || !eligible(h)) {
      if (!preview) return false
      preview = null
    } else {
      const amount = (progress - 0.45) / 0.55
      if (preview?.grip === h && preview.run?.pattern) {
        // Only the growth parameter changes during a hold. Keep the
        // connected patch, index buffer and all contact samples stable.
        const next = {...preview.run, progress: amount}
        runs = shell!.tearRuns = runs.map(r => (r === preview!.run ? next : r))
        preview.run = next
        return false
      }
      const marks = grow(shell!, current(), h, amount)
      if (marks === current()) return false
      preview = {grip: h!, marks}
      project()
      preview.run = runs.find(r => r.preview)
      return true
    }
    project()
    return true
  }
  return {
    sync,
    dispose,
    repairMesh,
    showProgress,
    tear(h: DamageHandleInput, progress = 1) {
      return !!eligible(h) && amend(grow(shell!, current(), h, progress))
    },
    repair(pick: DamageHandleInput | null | undefined) {
      if (!pick) return amend([])
      const id = pickDamage(runs, pick)
      return id != null && amend(repairDamage(current(), id))
    },
    canRepair(pick: DamageHandleInput | null | undefined) {
      return !suspended && pickDamage(runs, pick) != null
    },
    reset() {
      test?.reset()
      if (shell) sync(shell, item!)
      releaseTools()
    },
    matches(next: DamageBakeOwner | null | undefined) {
      return base === committedMarks(next) && revision === test?.revision
    },
    get suspended() {
      return suspended
    },
    get inactive() {
      return inactive
    },
    get runs() {
      return runs
    },
    get test() {
      return test
    },
  }
}
