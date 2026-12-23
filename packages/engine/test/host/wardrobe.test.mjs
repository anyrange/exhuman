import assert from 'node:assert/strict'
import test from 'node:test'
import * as Deferred from 'effect/Deferred'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as Document from '../../src/host/Document.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as IdGenerator from '../../src/host/IdGenerator.ts'
import * as Stage from '../../src/host/Stage.ts'
import * as Wardrobe from '../../src/host/Wardrobe.ts'

function makeState(overrides = {}) {
  return {
    version: 3,
    engine: 'epic',
    preset: 'neutral',
    name: 'Test 01',
    targets: {},
    prior: null,
    detail: {},
    layers: [],
    parametric: false,
    bodyDelta: 1,
    pose: 'relaxed',
    amount: 100,
    correctives: true,
    angles: {},
    translations: {},
    poseOffsets: null,
    reference: true,
    ranges: {creatorFit: false},
    custom: false,
    clean: false,
    head: {values: {}, expression: {}, rawExpression: {}},
    digits: {left: {}, right: {}},
    solved: null,
    sourceRaw: null,
    attachments: {},
    material: {},
    blend: {amount: 0, region: 'Whole'},
    look: {skin: '#c89173', clothing: true, shade: 'studio', hair: 'none'},
    wardrobe: {
      selected: 'sand-1',
      items: [
        {
          id: 'sand-1',
          type: 'sandTop',
          preset: 'sandTop',
          name: 'Sand top',
          visible: true,
          regions: {
            whole: {
              fabric: 'jersey',
              fit: {ease: 0, length: 100},
              material: {color: '#d9cfc1', opacity: 1},
              physical: {stretch: 50},
              contact: {enabled: false},
            },
          },
        },
      ],
    },
    ...overrides,
  }
}

function makeFakeGroup() {
  return {
    visible: true,
    parent: null,
    children: [],
    position: {x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z }, subVectors() {}},
    userData: {},
    add(child) {
      this.children.push(child)
      child.parent = this
    },
    removeFromParent() {
      if (!this.parent) return
      const idx = this.parent.children.indexOf(this)
      if (idx >= 0) this.parent.children.splice(idx, 1)
      this.parent = null
    },
  }
}

function makeHarness({
  runSettleImpl,
  failNextEdit = false,
} = {}) {
  const events = []
  const figureGroup = makeFakeGroup()
  const onUpdate = new Set()
  const studio = {wornLayers: undefined}
  let currentModel = {positions: new Float32Array(9), joints: new Float32Array(9), rotations: new Float32Array(12)}
  let stageLook = null
  let nextGarmentSeq = 0
  let shouldFailEdit = failNextEdit
  const solves = []

  const rawStage = {
    renderer: {shadowMap: {needsUpdate: false}, capabilities: {maxTextureSize: 4096}},
    onUpdate,
    onPosed: new Set(),
    figure: {
      group: figureGroup,
      studio,
      surface: {overrides: {async restore() {}}, library: {ready: () => Promise.resolve()}},
      wardrobe: null,
    },
    get model() {
      return currentModel
    },
    get look() {
      return stageLook
    },
    update(frame, look) {
      currentModel = frame
      stageLook = look
      for (const fn of onUpdate) stageLook = fn(frame, stageLook) ?? stageLook
    },
    render() {
      events.push(['stage.render'])
    },
    previewSurface() {},
    setOptics() {},
    setProjection() {},
    clearComparison() {},
    frame() {},
    dispose() {},
  }

  const fakeView = {
    focus() {},
    orient() {},
    restore() {},
    save() {
      return {position: [0, 1, 2], target: [0, 1, 0], crop: 'full', side: 'both'}
    },
    stop() {},
    dispose() {},
  }

  const createdLayers = new Map()
  const wardrobeBackend = {
    templates: {
      sandTop: {stretchFit: true},
      hoodie: {fitted: true},
      skirt: {draped: true},
      boots: {stretchFit: true},
    },
    garmentPresets: [
      {id: 'hoodie', type: 'hoodie', name: 'Washed hoodie'},
      {id: 'pleats', type: 'skirt', name: 'Pleated skirt'},
      {id: 'boots', type: 'boots', name: 'Combat boots'},
      {id: 'choker', type: 'choker', name: 'Silver choker', accessory: {id: 'choker'}},
    ],
    nightLooks: [{name: 'Heather', ref: 'heather', ids: ['hoodie', 'boots']}],
    fabrics: {jersey: {}, wool: {}, cotton: {}},
    damageRegions: () => [],
    surfaceFamily: item => (item?.type === 'choker' ? 'jewelry' : 'tailored'),
    isPullover: type => type === 'hoodie',
    hasClothing: state => Boolean(state.wardrobe?.items.some(i => i.visible !== false)),
    fittedBandKeys: () => null,
    underLayer: look => look,
    createLayer(_body, item) {
      const group = makeFakeGroup()
      const loose = item.type === 'hoodie' || item.type === 'skirt'
      const instance = {
        group,
        cloth: {id: item.id},
        rest: loose
          ? {
              get state() {
                return item.drape ? (item.regions.whole.fabric === 'wool' ? 'outdated' : 'settled') : null
              },
            }
          : null,
        pinIndices: () => [],
        worn: {positions: new Float32Array(3), indices: [], of: item.id},
        settleInput: loose
          ? () => ({key: 'k', base: new Float32Array(3), rotations: [], request: {type: item.type, indices: [0, 0, 0]}})
          : undefined,
        reset() {
          events.push(['layer.reset', item.id])
        },
        update(_frame, nextItem) {
          events.push(['layer.update', nextItem.id, nextItem.regions?.whole?.material?.color])
        },
        dispose() {
          events.push(['layer.dispose', item.id])
        },
      }
      createdLayers.set(item.id, instance)
      events.push(['layer.create', item.id])
      return instance
    },
    createLayerLight: () => () => {
      events.push(['shadeOutfit'])
    },
    garmentPreview: () => (surface, pose) => {
      events.push(['garmentPreview', Boolean(surface), Boolean(pose)])
    },
    addGarment(wardrobe, type, opts = {}) {
      const id = String(opts.id ?? `g-${++nextGarmentSeq}`)
      const item = {
        id,
        type,
        name: String(opts.name ?? type),
        preset: opts.preset,
        pattern: opts.pattern,
        visible: opts.visible !== false,
        regions: opts.regions ?? {
          whole: {
            fabric: 'jersey',
            fit: {ease: 0, length: 100},
            material: {color: '#ffffff', opacity: 1},
            physical: {stretch: 50},
            contact: {enabled: false},
          },
        },
      }
      wardrobe.items.unshift(item)
      wardrobe.selected = id
      return item
    },
    createWardrobe: () => ({items: [], selected: null}),
    editRegion(item, region, group, key, value) {
      item.regions[region][group][key] = value
    },
    removeGarment(wardrobe, id) {
      wardrobe.items = wardrobe.items.filter(i => i.id !== id)
    },
    setFabric(item, region, fabric) {
      item.regions[region].fabric = fabric
    },
    selectedGarment: w => w?.items.find(i => i.id === w.selected) ?? w?.items[0],
    normalizeWardrobe: raw => raw,
    packWardrobe: w => w,
    addAccessory(state, preset) {
      const w = (state.wardrobe ??= {items: [], selected: null})
      return wardrobeBackend.addGarment(w, preset.type, {name: preset.name, preset: preset.id})
    },
    addGarmentPreset(state, kind) {
      const preset = wardrobeBackend.garmentPresets.find(p => p.id === kind)
      if (!preset) throw Error('invalid preset')
      const w = (state.wardrobe ??= {items: [], selected: null})
      for (const other of w.items) {
        if (kind === 'hoodie' && other.type === 'sandTop') other.visible = false
      }
      const item = wardrobeBackend.addGarment(w, preset.type, {
        name: preset.name,
        preset: kind,
        ...(kind === 'pleats' ? {pattern: {panels: []}} : {}),
      })
      state.look.clothing = true
      state.look.shade = 'studio'
      return item
    },
    makeLook(look) {
      const temp = {look: {}, wardrobe: {items: [], selected: null}}
      for (const id of look.ids) wardrobeBackend.addGarmentPreset(temp, id)
      return temp.wardrobe
    },
    wearOutfit(state, packed) {
      state.wardrobe = structuredClone(packed)
      state.look.clothing = true
      state.look.shade = 'studio'
    },
    createHairFit: () => ({
      remember: () => events.push(['hairFit.remember']),
      read: () => [],
      snapshots: () => [],
      clear: () => events.push(['hairFit.clear']),
    }),
    createDamageTests: () => {
      let cleared = false
      return {
        session: () => null,
        hasDraft: () => false,
        confirmReplace: () => true,
        clearTests: () => {
          cleared = true
          events.push(['tests.clear'])
          return () => {
            cleared = false
            events.push(['tests.restore'])
          }
        },
        damageStatus: () => ({dirty: false, cleared}),
        bakeDamage() {},
        restoreIntact() {},
      }
    },
    createLibraryCache: () => ({
      async prepare(_body, _model, items) {
        events.push(['libraryCache.prepare', items.map(i => i.id)])
      },
      read: () => undefined,
      clear: () => events.push(['libraryCache.clear']),
    }),
    createGarmentPrograms: () => ({
      async warm(items) {
        events.push(['programs.warm', items.map(i => i.id)])
        return true
      },
      async warmStockings() {
        return true
      },
      dispose: () => events.push(['programs.dispose']),
    }),
    committedBody: (_root, _state, model) => {
      events.push(['committedBody'])
      return model
    },
    contactFrameForPrepare: (_root, _state, model) => model,
    runSettle: async (request, signal) => {
      solves.push(request)
      if (runSettleImpl) return runSettleImpl(request, signal)
      return {positions: new Float64Array([1, 2, 3]), stats: {meanMovementMm: 0.5, maxMovementMm: 2, minGapMm: 1}}
    },
    packDrape: () => ({key: 'baked-key', rotations: [0, 0, 0], offsets: ''}),
  }

  const stubAssets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({stub: true}),
      packageFile: () => Effect.succeed(new Uint8Array([1])),
      get: () => Effect.succeed(new Uint8Array([1])),
      put: () => Effect.succeed({id: 'a', name: 'a'}),
    }),
  )
  const docBackend = {
    isRigged: () => false,
    identityKey: () => 'k',
    lockMessage: 'locked',
    resetPoint: s => ({state: structuredClone(s)}),
  }

  const base = Layer.mergeAll(EngineClock.layer, IdGenerator.testLayer, stubAssets)
  const withStage = Stage.layerWith({createStage: async () => rawStage, createView: () => fakeView}).pipe(
    Layer.provideMerge(base),
  )
  const withDoc = Document.layerWith(docBackend).pipe(Layer.provideMerge(withStage))
  const fullLayer = Wardrobe.layerWith(wardrobeBackend).pipe(Layer.provideMerge(withDoc))

  return {
    layer: fullLayer,
    events,
    rawStage,
    figureGroup,
    onUpdate,
    onPosed: new Set(),
    studio,
    createdLayers,
    solves,
    setFailEdit: v => {
      shouldFailEdit = v
    },
    shouldFailEdit: () => shouldFailEdit,
  }
}

test('Wardrobe handles add, dye, fit, visibility, looks and remove, and never settles cloth by itself', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const wardrobe = yield* Wardrobe.Wardrobe

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      yield* wardrobe.attach({engine: 'epic'})
      wardrobe.setModelSync(h.rawStage.model)
      assert.equal(h.onUpdate.size, 1)
      assert.equal(typeof h.studio.wornLayers, 'function')

      // Initial render attaches sandTop layer (no rest needed -> fitStatus None).
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal(Option.isNone(yield* wardrobe.fitStatus('sand-1')), true)

      // Add fitted hoodie with color dye; conflicting sandTop gets hidden.
      const added = yield* wardrobe.addGarment('hoodie', {color: '#3d5a80'})
      assert.equal(added.type, 'hoodie')
      assert.equal(added.color, '#3d5a80')
      assert.deepEqual(added.hidden, ['Sand top'])

      // A loose garment hangs as it was cut until settling is asked for.
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal(Option.isNone(yield* wardrobe.fitStatus(added.id)), true)
      assert.equal(h.solves.length, 0)

      // Settling returns the drape. The caller puts it into the document, in an edit of its own.
      const [settled] = yield* wardrobe.settle([added.id], {amount: 0.5})
      assert.equal(settled.drape.key, 'baked-key')
      assert.equal(settled.stats.maxMovementMm, 2)
      assert.equal(h.solves[0].amount, 0.5)
      assert.equal(Option.isNone(yield* wardrobe.fitStatus(added.id)), true)
      const live = (yield* doc.current).wardrobe.items.find(i => i.id === added.id)
      live.drape = settled.drape
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal(Option.getOrNull(yield* wardrobe.fitStatus(added.id)), 'Settled')

      // Close-fitting clothes have nothing to settle.
      yield* wardrobe.setVisible('sand-1', true)
      stage.present(h.rawStage.model, (yield* doc.current).look)
      const tight = yield* Effect.flip(wardrobe.settle(['sand-1']))
      assert.equal(tight.reason, 'cannotSettle')
      assert.match(tight.message, /no loose cloth to settle/)
      const unknown = yield* Effect.flip(wardrobe.settle(['nobody']))
      assert.equal(unknown.reason, 'unknownGarment')
      assert.equal(h.solves.length, 1)

      // Hiding hoodie clears its fitStatus to None/null (no stale status on hidden items).
      yield* wardrobe.setVisible(added.id, false)
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal(Option.isNone(yield* wardrobe.fitStatus(added.id)), true)
      const hiddenList = yield* wardrobe.list()
      assert.equal(hiddenList.items.find(i => i.id === added.id)?.fit, null)

      // Showing it again brings the drape back.
      yield* wardrobe.setVisible(added.id, true)
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal((yield* wardrobe.list()).items.find(i => i.id === added.id)?.fit, 'Settled')

      // Dye and fit update garment state cleanly; invalid region/fabric/garment reject without mutating state.
      const dyed = yield* wardrobe.dye(added.id, '#112233')
      assert.equal(dyed.color, '#112233')
      const fitted = yield* wardrobe.fit(added.id, {values: {ease: 25}, fabric: 'wool'})
      assert.equal(fitted.fabric, 'wool')
      assert.deepEqual(fitted.values, {ease: 25})
      // Another fabric hangs differently: the drape stays, and says it is outdated.
      assert.equal((yield* wardrobe.list()).items.find(i => i.id === added.id)?.fit, 'Outdated')

      const badRegion = yield* Effect.flip(wardrobe.dye(added.id, '#ffffff', 'nonexistent'))
      assert.equal(badRegion._tag, 'WardrobeError')
      assert.equal(badRegion.reason, 'unknownRegion')

      const badFabric = yield* Effect.flip(wardrobe.fit(added.id, {fabric: 'unobtanium'}))
      assert.equal(badFabric._tag, 'WardrobeError')
      assert.equal(badFabric.reason, 'unknownFabric')
      assert.equal((yield* doc.current).wardrobe.items.find(i => i.id === added.id)?.regions.whole.fabric, 'wool')

      // Apply After Hours look replaces outfit and clears tests.
      const looked = yield* wardrobe.applyLook('heather')
      assert.equal(looked.look, 'Heather')
      assert.deepEqual(looked.items, ['Combat boots', 'Washed hoodie'])

      // Remove specific garment and then remove all.
      const remOne = yield* wardrobe.removeGarment('boots')
      assert.deepEqual(remOne.removed, ['Combat boots'])
      assert.equal(remOne.remaining, 1)
      const remAll = yield* wardrobe.removeGarment('all')
      assert.equal(remAll.remaining, 0)
    }).pipe(Effect.provide(h.layer)),
  )

  // Scoped disposal detaches onUpdate, clears wornLayers, and disposes layers and caches.
  assert.equal(h.onUpdate.size, 0)
  assert.equal(h.studio.wornLayers, undefined)
  assert.equal(h.events.some(e => e[0] === 'layer.dispose'), true)
  assert.equal(h.events.some(e => e[0] === 'libraryCache.clear'), true)
})

test('Wardrobe supports garment import, library preparation, committed publication, and rollback on failure', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const wardrobe = yield* Wardrobe.Wardrobe

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      yield* wardrobe.attach({engine: 'epic'})
      wardrobe.setModelSync(h.rawStage.model)

      // Import a saved garment JSON with deterministic IdGenerator ID.
      const savedGarment = {
        items: [
          {
            id: 'old-id',
            type: 'boots',
            name: 'Imported boots',
            visible: true,
            regions: {whole: {fabric: 'jersey', fit: {ease: 0}, material: {color: '#222222', opacity: 1}}},
          },
        ],
        selected: 'old-id',
      }
      const bytes = new TextEncoder().encode(JSON.stringify(savedGarment))
      const imported = yield* wardrobe.importGarment({name: 'boots.garment.json', bytes})
      assert.equal(imported.id, 'test-2')
      assert.equal(imported.type, 'boots')
      assert.equal(imported.appended, false)

      // Oversized or invalid JSON import fails cleanly without touching state.
      const beforeCount = (yield* doc.current).wardrobe.items.length
      const badImport = yield* Effect.flip(
        wardrobe.importGarment({name: 'bad.json', bytes: new TextEncoder().encode('not json')}),
      )
      assert.equal(badImport._tag, 'WardrobeError')
      assert.equal(badImport.reason, 'importFailed')
      assert.equal((yield* doc.current).wardrobe.items.length, beforeCount)

      // Library preparation warms shaders and worker cache.
      yield* wardrobe.prepareLibrary((yield* doc.current).wardrobe.items)
      assert.equal(h.events.some(e => e[0] === 'programs.warm'), true)
      assert.equal(h.events.some(e => e[0] === 'libraryCache.prepare'), true)

      // Committed publication detaches live groups, renders committed body, and restores even on throw.
      stage.present(h.rawStage.model, (yield* doc.current).look)
      assert.equal(h.figureGroup.children.length, 2)
      assert.throws(() => {
        wardrobe.committed(() => {
          throw Error('export aborted')
        }, true)
      }, /export aborted/)
      assert.equal(h.figureGroup.children.length, 2)
      assert.equal(h.events.some(e => e[0] === 'committedBody'), true)
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Wardrobe settling can be interrupted, and idle waits for it', async () => {
  const started = await Effect.runPromise(Deferred.make())
  let aborted = false
  const h = makeHarness({
    runSettleImpl: (_request, signal) =>
      new Promise((_resolve, reject) => {
        void Effect.runPromise(Deferred.succeed(started, undefined))
        signal.addEventListener(
          'abort',
          () => {
            aborted = true
            reject(new DOMException('Aborted', 'AbortError'))
          },
          {once: true},
        )
      }),
  })

  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const wardrobe = yield* Wardrobe.Wardrobe

      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      yield* wardrobe.attach({engine: 'epic'})
      wardrobe.setModelSync(h.rawStage.model)

      const added = yield* wardrobe.addGarment('hoodie')
      stage.present(h.rawStage.model, (yield* doc.current).look)

      const settleFiber = yield* Effect.forkChild(wardrobe.settle([added.id]))
      yield* Deferred.await(started)
      assert.equal(wardrobe.isBakingSync(), added.id)
      assert.equal((yield* wardrobe.status).bakingId, added.id)

      // Waiter on wardrobe.idle blocks until settling is interrupted.
      let idleDone = false
      const idleWaiter = yield* Effect.forkChild(
        wardrobe.idle.pipe(Effect.tap(() => Effect.sync(() => { idleDone = true }))),
      )
      yield* Effect.yieldNow
      assert.equal(idleDone, false)

      // Interrupting it aborts the AbortController and reopens idleLatch.
      yield* Fiber.interrupt(settleFiber)
      yield* Fiber.join(idleWaiter)
      assert.equal(aborted, true)
      assert.equal(idleDone, true)
      assert.equal(wardrobe.isBakingSync(), undefined)
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Wardrobe settles from the inside out, with the clothes beneath to rest on', async () => {
  const h = makeHarness()
  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      const stage = yield* Stage.Stage
      const wardrobe = yield* Wardrobe.Wardrobe
      yield* doc.initialize(makeState())
      yield* stage.mount({}, {engine: 'epic'})
      yield* wardrobe.attach({engine: 'epic'})
      wardrobe.setModelSync(h.rawStage.model)
      const skirt = yield* wardrobe.addGarment('pleats')
      const hoodie = yield* wardrobe.addGarment('hoodie')
      stage.present(h.rawStage.model, (yield* doc.current).look)
      const done = yield* wardrobe.settle([hoodie.id, skirt.id])
      assert.deepEqual(done.map(d => d.id), [skirt.id, hoodie.id])
      assert.ok(!h.solves[0].layers.some(l => l.of === hoodie.id), 'the hoodie does not press on the skirt')
      // The hoodie rests on the skirt as it has just settled, not as it hung before.
      assert.ok(h.solves[1].layers.some(l => l.positions instanceof Float64Array))
    }).pipe(Effect.provide(h.layer)),
  )
})
