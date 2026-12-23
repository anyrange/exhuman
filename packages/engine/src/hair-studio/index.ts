import {scalpRadius} from '../portrait/scalp.ts'
import {scalpField} from './scalp-field.ts'
import {surfaceFit} from './fit-surface.ts'
import * as T from 'three'
import {follower} from '../portrait/surface.ts'
import {projector} from '../portrait/attachment.ts'
import {N, stride, preset, style, knownCut, children} from './curves.ts'
import {isRooted, layWaves, rootedKeys} from './rooted.ts'
import {cutSource, trimFibers} from './trim.ts'
import {lockSession} from './locks/session.ts'
import {createLockSolver, lockDt} from './locks/motion.ts'
import {createLiveLocks} from './locks/live.ts'
import {createLockField} from './locks/field.ts'
import {settle} from './settle.ts'
import {contactField, garmentSurfaces} from './contact.ts'
import {earColliders} from './preview.ts'
import {simulate, shakeForce, dt} from './dynamics.ts'
import {strands} from './render.ts'
import {decodeAsset, fittedGeometry, validateGroomAsset} from './import.ts'
import {bindEpicRoots} from './epic-grooms.ts'
import type {HeadFrame} from '../types/frame.ts'
import type {ObjectUserData} from '../types/three-ext.ts'
import type {ScalpRadius} from '../types/portrait.ts'
import type {
  ContactField,
  EpicGroomData,
  HairAsset,
  HairBakeInput,
  HairBase,
  HairBinder,
  HairDeform,
  HairLook,
  HairMotionPreview,
  HairStudioApi,
  HairStudioBody,
  HairStudioFrame,
  OrderSample,
  ScalpField,
  StrandOnlyAsset,
  StrandView,
  StudioGroom,
  StyledGroom,
  SurfaceFit,
  SurfaceLayer,
} from '../types/hair.ts'

// Compare the actual fitted output before retiring a reusable bake. A new
// garment field can differ entirely below the tips, even on the same body.
function identical(a: ArrayLike<number> | null | undefined, b: ArrayLike<number> | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

export function hairStudio(body: HairStudioBody, parent: T.Object3D): HairStudioApi {
  const root = new T.Group()
  root.name = 'Hair Studio'
  parent.add(root)
  let bind: HairDeform,
    project: HairBinder | undefined,
    base: HairBase | null | undefined,
    asset: HairAsset | null | undefined,
    key: string | null | undefined,
    shapeKey: string | null | undefined,
    source: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> | null | undefined,
    view: StrandView | null | undefined,
    current: StyledGroom | null | undefined,
    physics: ReturnType<typeof simulate> | ReturnType<typeof createLockSolver> | Worker | null | undefined,
    request: number | undefined,
    model: HairStudioFrame | undefined,
    look: HairLook | undefined,
    colliders: unknown,
    canShow: boolean | undefined,
    lastHead: T.Quaternion | null | undefined
  let contact: ContactField | null | undefined,
    scalp: ScalpField | null | undefined,
    fitKey: SurfaceFit | null | undefined,
    stats: unknown,
    liveTime: number | null = null,
    liveField: ReturnType<ReturnType<typeof createLockField>> | null | undefined,
    liveUpdate: ReturnType<typeof createLockField> | null | undefined,
    live: ReturnType<typeof createLiveLocks> | null | undefined
  let shakeWorker: Worker | null | undefined
  let mode = 'Hybrid',
    preferred: string | undefined,
    lastGroom: StudioGroom | undefined,
    playing: HairMotionPreview | null | undefined,
    brushing = false,
    shakeToken = 0
  const session = lockSession(root, () => {
    const restart = physics && !playing && root.visible && wantsLocks()
    if (restart) stop()
    display()
    if (!root.visible || !look?.groom) return
    if (playing) applyMotion(playing)
    else if (!model!.hairPlayback && wantsLocks() && (restart || look.groom.wind)) shake(false)
    api.render?.()
  })
  const wantsLocks = () => !brushing && (mode === 'Hybrid' || mode === 'Locks')
  const ensureLocks = (options?: {rebuild?: boolean}): Promise<unknown> => session.ensure(options)
  function surfaces(m: HairStudioFrame): SurfaceLayer[] {
    const layers: SurfaceLayer[] = [{positions: m.positions, index: body.triangles, anchor: body.anchor}]
    if (
      api.wornLayers &&
      !m.hairPlayback &&
      !m.preview &&
      (look?.clothing === false || model?.preview || model?.routinePreview)
    ) {
      layers.push(...api.wornLayers(m))
      return layers
    }
    for (const group of parent.parent?.children ?? []) {
      if (
        group.visible &&
        ((group.userData as ObjectUserData).exhumanGarment ?? (group.userData as ObjectUserData).ultrahumanGarment)
      )
        layers.push(...garmentSurfaces(group))
    }
    return layers
  }
  function clear() {
    stop()
    session.bind(null)
    view?.dispose()
    view = null
    liveField = liveUpdate = null
    brushing = false
    source?.removeFromParent()
    source?.geometry.dispose()
    source?.material.dispose()
    contact = scalp = fitKey = stats = liveTime = current = null
    base = key = shapeKey = source = playing = null
  }
  function stop() {
    ++shakeToken
    shakeWorker?.terminate()
    shakeWorker = null
    if (request) cancelAnimationFrame(request)
    request = 0
    if (view) {
      view.resetMotion()
      if (view.guides.visible) view.paint(current!.out)
      view.useContact()
    }
    session.view?.applyMotion(null)
    session.view?.useSupport(null)
    physics = live = null
  }
  function shake(pulse = true, kick = [0, 0, 0], background = true): void {
    if (!view || !root.visible || playing) return
    stop()
    if (wantsLocks() && !session.bake && typeof Worker !== 'undefined') {
      if (!pulse) return
      const token = shakeToken
      ensureLocks()
        .then(() => {
          if (token === shakeToken) shake(true, kick)
        })
        .catch(() => {})
      return
    }
    const hybrid = wantsLocks() && session.view
    const interval = hybrid ? lockDt : dt
    // Keep a manual strand test off the input thread. Live head motion,
    // visible guide lines and Hybrid have separate synchronous consumers.
    let pose: Float32Array | null | undefined,
      busy = false,
      ready = false,
      sent = 0
    if (background && pulse && !hybrid && !model!.hairPlayback && view.mesh.visible && typeof Worker !== 'undefined') {
      try {
        const worker = (shakeWorker = new Worker(new URL('./strand-worker.ts', import.meta.url), {
          type: 'module',
          name: 'Strand shake',
        }))
        worker.onmessage = ({data}: MessageEvent<Float32Array>) => {
          pose = data
          busy = false
          ready = true
        }
        worker.onerror = worker.onmessageerror = () => {
          if (worker === shakeWorker) shake(pulse, kick, false)
        }
        const {out, holds} = current!
        worker.postMessage({styled: {out, holds}, kick, contact: contact!.data, scalp: scalp!.data})
      } catch {
        shakeWorker?.terminate()
        shakeWorker = null
      }
    }
    const solver = (physics =
      shakeWorker ??
      (hybrid
        ? createLockSolver(session.bake!.rig, look!.groom!, {
            scalp,
            contact: liveField ?? contact,
            colliders: earColliders as never[],
          })
        : simulate(current!, look!.groom!, earColliders as never[], scalp, contact)))
    let clock = 0,
      last = performance.now(),
      acc = 0
    function tick(now: number): void {
      if (physics !== solver) return
      acc += Math.min(0.05, (now - last) / 1000)
      last = now
      let changed = false
      if (clock >= 3.6 && !look!.groom!.wind) acc = 0
      while (acc >= interval) {
        if (!shakeWorker)
          (solver as ReturnType<typeof simulate> | ReturnType<typeof createLockSolver>).step(
            clock,
            pulse ? shakeForce(clock) : 0,
            clock < 0.09 ? kick : undefined,
          )
        clock += interval
        acc -= interval
        changed = true
      }
      if (shakeWorker) changed = ready
      if (changed) {
        ready = false
        if (hybrid)
          hybrid.applyMotion(
            (solver as ReturnType<typeof createLockSolver>).delta,
            (solver as ReturnType<typeof createLockSolver>).fan,
          )
        else {
          ;(view!.motion.image.data as Float32Array).set(pose ?? (solver as ReturnType<typeof simulate>).delta)
          view!.motion.needsUpdate = true
          if (view!.guides.visible) view!.paint((solver as ReturnType<typeof simulate>).p)
        }
        // Only the Hybrid core casts shadows. Moving transparent strands
        // or guide lines leaves the existing light-space depth map valid.
        if (!model!.hairPlayback) api.render?.(!!hybrid)
      }
      // One request in flight, even if the display runs ahead of the solver.
      // Send the consumed buffer back for reuse and coalesce elapsed steps.
      if (shakeWorker && !busy && clock > sent) {
        const {stiffness, damping, wind} = look!.groom!
        shakeWorker.postMessage({until: clock, settings: {stiffness, damping, wind}, pose}, pose ? [pose.buffer] : [])
        sent = clock
        busy = true
        pose = null
      }
      if (clock < 3.6 || look!.groom!.wind || busy) request = requestAnimationFrame(tick)
      else {
        shakeWorker?.terminate()
        shakeWorker = physics = null
      }
    }
    request = requestAnimationFrame(tick)
  }
  function display(v = mode): void {
    if (v !== mode && physics) stop()
    mode = v
    if (source) {
      source.visible = !!look!.groom?.pending || v === 'Shape'
      source.material.wireframe = !!look!.groom?.wire
    }
    if (!view || !look?.groom) return
    const hybrid = session.view
    if (wantsLocks() && root.visible) session.schedule()
    view.guides.visible = v === 'Guides'
    if (hybrid) {
      hybrid.mesh.visible = wantsLocks() && !source?.visible
      hybrid.setDebug(v)
      if (hybrid.mesh.visible) hybrid.update(look, !!playing || liveTime !== null)
    }
    if (hybrid?.mesh.visible) view.suspend()
    else view.resume()
    view.mesh.visible = !view.guides.visible && !source?.visible && !hybrid?.mesh.visible
  }
  function material(dynamic = false): void {
    if (session.view?.mesh.visible) session.view.update(look, dynamic)
    // The editable source also supplies library thumbnails and brush strokes.
    if (!dynamic || !session.view?.mesh.visible) view!.update(look!, dynamic)
  }
  function applyMotion(preview: HairMotionPreview): void {
    const {motion, hairKey} = preview
    if (hairKey && hairKey !== 'strands') {
      // A replacement player can be preparing another fit while this one
      // finishes. Equal-sized palettes can still describe different locks.
      if (hairKey === session.bake?.key) {
        session.view!.applyMotion(motion, preview.fan)
        session.view!.useSupport(
          preview.supportA as Uint8Array | null | undefined,
          preview.supportB as Uint8Array | null | undefined,
          preview.supportMix,
        )
      }
      return
    }
    view!.useContact(preview.contact, preview.contactSlots, preview.strandOrder)
    if (motion && motion.length !== view!.motion.image.data!.length)
      throw Error('Hair guides changed during playback. Rebuild Dynamic.')
    if (motion) {
      ;(view!.motion.image.data as Float32Array).set(motion)
      view!.motion.needsUpdate = true
      if (view!.guides.visible) {
        const p = (view!.guidePose ??= current!.out.slice())
        for (let i = 0; i < p.length; i++) p[i] = current!.out[i] + motion[i + Math.floor(i / 3)]
        view!.paint(p)
      }
    }
  }
  function update(m: HairStudioFrame, appearance: HairLook, visible = true): void {
    const loadPreview = m.loadPreview && model?.rest === m.rest
    // Editor controls can delete or replace the groom on the same look object.
    const switched = lastGroom !== appearance.groom
    if (switched && physics) stop()
    if (!appearance.groom && lastGroom) {
      clear()
      asset = null
      api.assetId = undefined
    }
    model = m
    look = appearance
    canShow = visible
    const s = (lastGroom = appearance.groom)
    const target = s?.renderMode === 'strands' ? 'Strands' : 'Hybrid'
    if (switched || preferred !== target || ((m.preview || m.hairPlayback) && target !== mode)) {
      preferred = target
      if (!brushing && s) display(target)
    }
    const canSee = root.visible
    root.visible = !!(visible && appearance.hair === 'studio' && s)
    if (!root.visible) {
      if (physics || playing || canSee) stop()
      playing = null
      // Keep the latest inputs for refresh, but don't touch the fitted
      // buffers until a visible frame or an explicit bake needs them.
      lastHead = null
      return
    }
    // The portrait transform carries the fitted strands with the skull.
    // A load test changes support, without authoring a new scalp or outfit.
    if ((appearance.bodyEditing || loadPreview) && canSee && view && !s!.pending) {
      if (physics || playing) stop()
      lastHead = playing = null
      material(loadPreview)
      return
    }
    const old = parent.quaternion.clone()
    const previous = lastHead
    lastHead = old
    if (m.preview && playing === m.preview && view) {
      material(true)
      applyMotion(playing)
      return
    }
    // Unrecorded clips drive the live spines continuously. Rasterize the
    // moving outfit at the key rate, decoupled from the display refresh.
    // A live routine is always based on the original fit. Re-showing it
    // must not refit against a posed scalp or replace the in-flight rig.
    if (m.routinePreview && playing) {
      stop()
      playing = null
    }
    if (m.hairPlayback && (canSee || m.routinePreview) && view && !playing) {
      const now = performance.now(),
        hybrid = session.view?.mesh.visible && session.view
      if (wantsLocks() && !hybrid && typeof Worker !== 'undefined') {
        // Keep the fitted shape attached to the head until the new lock
        // bake arrives. Never spin up a second, dense solver for this gap.
        session.schedule()
        material(false)
        return
      }
      if (hybrid && !live) {
        stop()
        liveTime = liveField = null
        liveUpdate?.reset?.()
        live = createLiveLocks(session.bake!.rig, s!, {scalp, colliders: earColliders, contact})
        physics = live.solver
      }
      if (liveTime === null || now - liveTime >= 100) {
        if (hybrid) {
          liveField = (liveUpdate ??= createLockField())(surfaces(m), parent.matrix.clone().invert())
          session.view.useSupport(liveField.support())
        } else view.useSurface(contactField(surfaces(m), parent.matrix.clone().invert()))
        liveTime = now
      }
      material(true)
      if (hybrid) {
        const steps = (physics as ReturnType<typeof createLockSolver>).stats.steps
        const motion = live!.update(parent.matrix, now / 1000, liveField)
        if (steps !== (physics as ReturnType<typeof createLockSolver>).stats.steps)
          hybrid.applyMotion(motion, (physics as ReturnType<typeof createLockSolver>).fan)
      } else if (!physics && previous?.angleTo(old)! > 0.004)
        shake(false, [(previous!.y - old.y) * 200, 0, (previous!.x - old.x) * 160])
      return
    }
    if (liveTime !== null) {
      if (live) stop()
      view?.useSurface(contact!)
      liveTime = liveField = liveUpdate = null
      session.view?.useSupport(null)
    }
    const leaving = !!playing
    if (playing || m.preview) stop()
    playing = null
    fit(m, s!)
    if (s!.pending) {
      display()
      return
    }
    playing = m.preview
    display()
    if (!playing || !session.view?.mesh.visible) view!.update(look, !!playing)
    if (playing) {
      applyMotion(playing)
      return
    }
    colliders = earColliders
    const change = leaving ? 0 : (previous?.angleTo(old) ?? 0)
    if (change > 0.004 && change < 1.4) shake(false, [(previous!.y - old.y) * 200, 0, (previous!.x - old.x) * 160])
    else if (s!.wind && !physics) shake(false)
  }
  function fit(m: HairStudioFrame, s: StudioGroom, matrix = parent.matrix): void {
    // The portrait parent follows the animated skull. Bind the groom to
    // the fitted scalp once, so each expression keeps the same strands.
    const head = m.preview?.scalp ?? m.head ?? m.rest?.head
    if (s.cut === 'custom') {
      if (!asset) throw Error('Reopen the project file containing this wig.')
      validateGroomAsset(s, asset)
      const next = asset.strandOnly ? 'strands' : JSON.stringify(s.fit)
      if (shapeKey !== next) {
        clear()
        shapeKey = next
        if (!asset.strandOnly) {
          source = new T.Mesh(
            fittedGeometry(asset, s.fit!),
            new T.MeshStandardMaterial({side: T.DoubleSide, roughness: 0.55, color: 0x8d847f}),
          )
          source.name = 'Wig reference'
          root.add(source)
        }
      }
      if (s.pending) return
      if (!asset.src) throw Error('Approve this shape before editing strands.')
    } else if (source) clear()
    const skull = (azimuth: number, latitude: number) => api.scalpRadius(azimuth, latitude) * 0.001
    // Moving a parting or a fringe on a rooted cut grows the hair again.
    const recipe = isRooted(s.cut) ? JSON.stringify(rootedKeys.map(k => s[k])) : undefined
    if (base?.cut !== s.cut || base.recipe !== recipe) {
      base =
        s.cut === 'custom'
          ? ({...asset, cut: s.cut} as HairBase)
          : {...preset(s.cut, s, skull), cut: s.cut, skull, recipe}
      const roots = new Float32Array(base.src.length / N)
      for (let k = 0; k < roots.length; k += 3) roots.set(base.src.subarray(k * N, k * N + 3), k)
      bind = base.anchors
        ? bindEpicRoots(base as EpicGroomData, body, base!.links!.length)
        : (project ??= projector(body, true, true))(roots)
      base.roots = roots
      if (base.fibers) {
        const points = new Float32Array(base.fibers.length / N)
        for (let k = 0; k < points.length; k += 3) points.set(base.fibers.subarray(k * N, k * N + 3), k)
        base!.bindFibers = base!.anchors ? bindEpicRoots(base as EpicGroomData, body) : project!(points)
        base.fiberRoots = new Float32Array(points.length)
      }
      key = null
    }
    const roots = new Float32Array(base!.roots!.length)
    bind(roots, head as HeadFrame | undefined)
    const {cut, density, length, part, volume, curl, clump, frizz, hold, zones, edits} = s
    if (!Number.isInteger(density) || density < 1 || density > 20000 || !knownCut(cut))
      throw Error('Invalid hair preset or strand count.')
    const geometryEdits = edits.filter(e => e.op !== 'Tint' && e.op !== 'Untint')
    const next = JSON.stringify([
      cut,
      density,
      length,
      part,
      volume,
      curl,
      clump,
      frizz,
      hold,
      zones,
      geometryEdits,
      s.endHeight,
      s.tipVariation,
      s.taper,
      s.bangs,
      s.fade,
      s.fadeHeight,
      s.waveSize,
      recipe,
    ])
    const layers = m.preview ? null : surfaces(m)
    const signature = layers ? surfaceFit(fitKey, layers, matrix) : fitKey
    const edited = key !== next || !base!.prev || roots.some((x, i) => Math.abs(x - base!.prev![i]) > 0.00001)
    if (!edited && signature === fitKey) return
    const field: ContactField =
      contact && signature === fitKey ? contact : contactField(layers ?? surfaces(m), matrix.clone().invert())
    if (!edited && identical(contact?.data, field.data)) {
      fitKey = signature
      return
    }
    base!.bindFibers?.(base!.fiberRoots!, head as HeadFrame | undefined)
    if (base.strandOnly && (base.endHeight !== s.endHeight || base.tipVariation !== s.tipVariation)) {
      // The cut never moves a root, so existing scalp bindings stay valid.
      base = {...base, ...cutSource(asset as StrandOnlyAsset, s), endHeight: s.endHeight, tipVariation: s.tipVariation}
    }
    const styled: StyledGroom = style(base, s, roots)
    const fibers = children(base, styled, s)
    const follow = cut === 'custom' && !base.strandOnly && s.fit?.follow ? {base, groom: s} : null
    // The close crop is fixed to the scalp. Its nape hairs should stay on
    // the skin instead of being routed around the collar like long locks.
    stats = base.closeCrop ? null : settle(styled, fibers, field, follow as never, base.grown ? 6 : 12)
    if (base.grown) layWaves(base, styled.out, fibers.out, base.closeCrop ? null : field)
    trimFibers(base, fibers, s)
    fitKey = signature
    if (!edited && view && identical(current!.out, styled.out) && identical(view.fibers.out, fibers.out)) {
      // The collision texture can still have changed. Keep both the running
      // solver and any in-flight lock build bound to the same field object.
      contact!.data.set(field.data)
      shakeWorker?.postMessage({contact: contact!.data})
      view.useSurface(contact!)
      session.view?.useSurface(contact!)
      return
    }
    stop()
    view?.dispose()
    current = styled
    scalp = scalpField(body, head)
    contact = field
    view = strands(base, current, s, scalp, fibers, contact, {
      body: () => fitKey && {...fitKey.layers[0], inverse: fitKey.inverse},
      render: () => {
        if (root.visible && view?.mesh.visible) api.render?.(false)
      },
    })
    root.add(view.mesh, view.guides)
    session.bind({base, current, fibers, scalp, contact})
    key = next
    base.prev = roots
    view.guides.visible = mode === 'Guides'
    view.mesh.visible = !view.guides.visible && !source?.visible
  }
  // Playback includes the equipped hairstyle even if it starts hidden.
  // Resolve it once when a job actually needs its guides and followers.
  function fitMotion(frame: HairStudioFrame, settings: StudioGroom): void {
    if (model?.preview && view && model.preview.scalp === frame.head && !api.wornLayers) {
      // The original clothing groups are hidden during preview. The previous
      // fitted rest field remains authoritative when editing this same actor.
      fit(model, settings)
    } else if (model && !model.preview && !model.hairPlayback && !model.loadPreview && model.rest === frame.rest) {
      fit(model, settings)
    } else {
      // The previous loop may still be playing during a replacement bake.
      // Use the requested pose's skull transform, never the playhead's.
      const skull = new T.Object3D()
      follower(body.anchor, skull)(frame.positions, frame.head!.anchor)
      fit(frame, settings, skull.matrix)
    }
  }
  function prepareMotion(frame: HairStudioFrame, settings: StudioGroom): Promise<unknown> | undefined {
    fitMotion(frame, settings)
    if (settings.renderMode !== 'strands' && !session.bake) return ensureLocks()
  }
  function bakeInput(frame: HairStudioFrame, settings: StudioGroom): HairBakeInput {
    fitMotion(frame, settings)
    if (settings.renderMode !== 'strands' && typeof Worker !== 'undefined' && !session.bake)
      throw Error('The hairstyle changed during motion setup. Restart Dynamic.')
    if (settings.renderMode !== 'strands' && session.bake) {
      const {rig, key: lockKey} = session.bake
      return {settings, rig, lockKey, scale: frame.head!.scale}
    }
    const {out, ids, times} = view!.fibers
    return {
      settings,
      src: base!.fibers ? base!.src.slice() : null,
      scale: frame.head!.scale,
      rest: current!.out.slice(),
      fibers: {out, ids, times},
    }
  }
  // Predict the exact portrait transform without moving the displayed head.
  const nextSkull = new T.Group(),
    nextWorld = new T.Matrix4(),
    followNext = follower(body.anchor, nextSkull)
  function prepareOrder(sample: OrderSample, slots?: Uint32Array | null): unknown {
    if (!playing || !root.visible || !view?.mesh.visible || !parent.parent) return
    followNext(sample.positions[0], sample.positions[1])
    nextWorld
      .multiplyMatrices(parent.parent.matrixWorld, nextSkull.matrix)
      .multiply(root.matrix)
      .multiply(view.mesh.matrix)
    return view.prepareOrder(nextWorld, sample, slots)
  }
  let radius: ScalpRadius | undefined
  const api: HairStudioApi = {
    root,
    update,
    shake,
    stop,
    display,
    prepareMotion,
    bakeInput,
    ensureLocks,
    prepareOrder,
    watchLocks: session.watch,
    get lockStatus() {
      return session.status
    },
    get locks() {
      return session.bake
    },
    get hybrid() {
      return session.view
    },
    brush(active) {
      brushing = active
      display()
      if (view) material(!!playing)
    },
    dispose() {
      clear()
      session.dispose()
      root.removeFromParent()
    },
    attach(id, bytes) {
      const next = bytes ? decodeAsset(bytes) : null
      clear()
      asset = next
      api.assetId = id
      preferred = undefined
      mode = 'Hybrid'
    },
    refresh() {
      if (model) {
        update(model, look!, canShow)
        api.render?.()
      }
    },
    refit() {
      fitKey = null
      if (root.visible) api.refresh()
      else if (model && look!.hair === 'studio' && !look!.groom?.pending) fit(model, look!.groom!)
    },
    get scalpRadius() {
      return (radius ??= scalpRadius(body))
    },
    get contact() {
      return contact
    },
    get scalp() {
      return scalp
    },
    get stats() {
      return stats
    },
    get source() {
      return source
    },
    get view() {
      return view
    },
    get asset() {
      return asset
    },
    get styled() {
      return current
    },
    get base() {
      return base
    },
    get colliders() {
      return colliders
    },
    get mode() {
      return mode
    },
    get simulation() {
      return physics
    },
    // A lock bake is scheduled or running, or a strand test is still settling (wind never settles).
    get settling() {
      return root.visible && ((wantsLocks() && session.pending) || (!!physics && !live && !look?.groom?.wind))
    },
  }
  return api
}
