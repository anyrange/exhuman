import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as BodySolver from '../../src/host/BodySolver.ts'
import * as Capture from '../../src/host/Capture.ts'
import * as Document from '../../src/host/Document.ts'
import * as EngineClock from '../../src/host/EngineClock.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'
import * as EngineSession from '../../src/host/EngineSession.ts'
import * as Groom from '../../src/host/Groom.ts'
import * as IdGenerator from '../../src/host/IdGenerator.ts'
import * as Stage from '../../src/host/Stage.ts'
import * as Stream from 'effect/Stream'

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
    look: {skin: '#c89173', light: 'nocturne'},
    ...overrides,
  }
}

function makeFakeCanvasFactory(log, opts = {}) {
  const canvases = []
  return {
    canvases,
    createCanvas() {
      const ops = []
      const canvas = {
        width: 0,
        height: 0,
        ops,
        getContext(type) {
          if (type !== '2d' || opts.nullContext) return null
          return {
            fillStyle: '',
            font: '',
            textBaseline: 'alphabetic',
            fillRect(x, y, w, h) {
              ops.push(['fillRect', this.fillStyle, x, y, w, h])
            },
            drawImage(...args) {
              ops.push(['drawImage', ...args])
            },
            fillText(text, x, y) {
              ops.push(['fillText', text, x, y])
            },
            save() {
              ops.push(['save'])
            },
            restore() {
              ops.push(['restore'])
            },
            scale(x, y) {
              ops.push(['scale', x, y])
            },
            createRadialGradient(...args) {
              const stops = []
              ops.push(['radialGradient', args, stops])
              return {
                addColorStop(offset, color) {
                  stops.push([offset, color])
                },
              }
            },
          }
        },
        toDataURL(mime, quality) {
          log.push(['toDataURL', mime, quality, this.width, this.height])
          if (opts.failEncode) throw Error('encode failed')
          // Minimal valid base64 payload representing deterministic bytes.
          return `data:${mime};base64,${Capture.encodeBase64(new Uint8Array([1, 2, 3, 4]))}`
        },
      }
      canvases.push(canvas)
      return canvas
    },
  }
}

function makeHarness({
  failStudioRender = false,
  settling = false,
  canvasOpts = {},
  hooksOverrides = {},
  stateOverrides = {},
} = {}) {
  const log = []
  const floorA = {visible: true}
  const floorB = {visible: false}
  let bufWidth = 768
  let bufHeight = 1024
  let pixelRatio = 2
  let isSettling = settling
  let settleSteps = 0

  const domElement = {
    get width() {
      return bufWidth
    },
    get height() {
      return bufHeight
    },
  }

  const rawStage = {
    renderer: {
      domElement,
      capabilities: {maxTextureSize: 4096},
      getSize(target) {
        target.x = 768
        target.y = 1024
        return target
      },
      getPixelRatio() {
        return pixelRatio
      },
      setDrawingBufferSize(w, h, r) {
        log.push(['setDrawingBufferSize', w, h, r])
        bufWidth = w
        bufHeight = h
        pixelRatio = r
      },
    },
    cropGate: 0,
    cropDepth: 0,
    floor: {floor: floorA},
    floors: [floorA, floorB],
    look: {groom: {cut: 'waves', wind: 0}},
    figure: {
      surface: {
        overrides: {async restore() {}},
        library: {ready: () => Promise.resolve()},
      },
      studio: {
        root: {visible: true},
        mode: 'Strands',
        lockStatus: {phase: 'idle'},
        locks: null,
        hybrid: null,
        get simulation() {
          return isSettling
            ? {
                delta: new Float32Array(12),
                p: new Float32Array(9),
                step() {
                  settleSteps++
                },
              }
            : null
        },
        get settling() {
          return isSettling
        },
        view: {motion: {image: {data: new Float32Array(12)}, needsUpdate: false}, guides: {visible: false}},
        stop() {
          log.push(['studio.stop'])
          isSettling = false
        },
        render() {
          log.push(['studio.render'])
        },
      },
    },
    update() {},
    render(opts) {
      log.push(['stage.render', opts ?? null, floorA.visible, floorB.visible])
      if (opts?.studioOnly && failStudioRender) throw Error('webgl context lost')
    },
    previewSurface() {},
    setOptics() {},
    setProjection() {},
    clearComparison() {},
    frame() {},
    dispose() {},
  }

  const view = {
    focus(crop, angle, animated, side) {
      log.push(['view.focus', crop, angle, animated, side])
    },
    orient(id, animated) {
      log.push(['view.orient', id, animated])
    },
    restore(vp) {
      log.push(['view.restore', vp])
    },
    save(crop, side) {
      return {position: [0, 1.5, 2.5], target: [0, 1.2, 0], crop, side}
    },
    stop() {
      log.push(['view.stop'])
    },
    dispose() {},
  }

  const canvasFactory = makeFakeCanvasFactory(log, canvasOpts)
  const captureBackend = {
    createCanvas: () => canvasFactory.createCanvas(),
    decodeImage: async url => {
      log.push(['decodeImage', url.slice(0, 32)])
      if (canvasOpts.failDecode) throw Error('corrupt png')
      return {src: url}
    },
    moodBackground: id => (id === 'nocturne' ? 'radial-gradient(at 50% 35%, #2a2826 0%, #111010 100%)' : undefined),
  }

  const hooks = {
    async waitLegacyIdle() {
      log.push(['waitLegacyIdle'])
    },
    pauseMotion() {
      log.push(['pauseMotion'])
    },
    async holdEyesStill(fn) {
      log.push(['eyes.still:enter'])
      try {
        return await fn()
      } finally {
        log.push(['eyes.still:exit'])
      }
    },
    ...hooksOverrides,
  }

  const root = {
    engine: 'epic',
    controls: [],
    poses: {relaxed: 'Relaxed'},
    head: {direct: true, async enableCreator() {}, measure: () => []},
    native: {ranges: () => []},
    evaluate: () => ({
      raw: new Float32Array([1]),
      values: [170],
      positions: new Float32Array([0, 0, 0]),
      joints: new Float32Array([0, 1, 0]),
      restJoints: new Float32Array([0, 1, 0]),
    }),
  }

  const assets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({stub: true}),
      packageFile: key => Effect.fail(new AssetStore.AssetMissing({key, cause: Error('missing')})),
      get: () => Effect.succeed(new Uint8Array()),
      put: () => Effect.succeed({id: 'a', name: 'a'}),
    }),
  )
  const runtime = Layer.succeed(
    EngineRuntime.EngineRuntime,
    EngineRuntime.EngineRuntime.of({
      load: () => Effect.succeed({root, library: null, athletic: null}),
      progress: Stream.empty,
    }),
  )
  const docBackend = {
    isRigged: () => false,
    identityKey: () => 'k',
    lockMessage: 'locked',
    resetPoint: s => ({state: structuredClone(s)}),
  }
  const solverBackend = {
    athleticKey: 'builtin:athletic',
    calculate: body => body.evaluate({}, 'relaxed'),
    presetsFor: () => ['neutral'],
    labelOf: id => id,
    hasRegions: () => false,
    readIdentity: async () => {
      throw Error('unused')
    },
    prepareLook: async () => {},
    measurements: () => '',
  }
  const groomBackend = {
    prepareEpicGroom: async () => {},
    installedGrooms: async () => [],
    strandDt: 1 / 120,
    lockDt: 1 / 60,
    shakeForce: () => 0,
    createStrandSolver: () => ({delta: new Float32Array(12), p: new Float32Array(9), step() {}}),
  }

  const base = Layer.mergeAll(IdGenerator.testLayer, EngineClock.layer, assets, runtime)
  const withStage = Stage.layerWith({createStage: async () => rawStage, createView: () => view}).pipe(
    Layer.provideMerge(base),
  )
  const withCore = Layer.mergeAll(
    Document.layerWith(docBackend),
    BodySolver.layerWith(solverBackend),
    Groom.layerWith(groomBackend),
  ).pipe(Layer.provideMerge(withStage))
  const withSession = EngineSession.layerWith({
    ...EngineSession.noopSubsystems,
    checkRig: async () => {},
  }).pipe(Layer.provideMerge(withCore))
  const fullLayer = Capture.layerWith(hooks, captureBackend).pipe(Layer.provideMerge(withSession))

  return {
    layer: fullLayer,
    log,
    floorA,
    floorB,
    canvases: canvasFactory.canvases,
    getBufferState: () => ({bufWidth, bufHeight, pixelRatio}),
    getSettleSteps: () => settleSteps,
    initialState: makeState(stateOverrides),
  }
}

test('Capture.still waits for readiness/settle, frames deterministically, paints backdrop, and restores buffer & floors', async t => {
  globalThis.requestAnimationFrame = fn => {
    queueMicrotask(() => fn(16))
    return 1
  }
  globalThis.cancelAnimationFrame = () => {}
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })

  const h = makeHarness({settling: true})

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const session = yield* EngineSession.EngineSession
      const capture = yield* Capture.Capture

      yield* stage.mount({}, {engine: 'epic'})
      yield* session.initialize(h.initialState)

      // 1) Default settle:true settles active hair synchronously before capturing with mood gradient backdrop.
      const res = yield* capture.still({view: 'threeQuarter', crop: 'head', width: 512, height: 512})
      assert.equal(res.format, 'png')
      assert.equal(res.width, 384) // 512 * (768/1024) aspect
      assert.equal(res.height, 512)
      assert.equal(res.settling, false)
      assert.deepEqual(Array.from(res.bytes), [1, 2, 3, 4])
      assert.equal(h.getSettleSteps(), 432) // 3.6s * 120Hz
      // Buffer restored to original 768x1024@2x after capture.
      assert.deepEqual(h.getBufferState(), {bufWidth: 768, bufHeight: 1024, pixelRatio: 2})
      // Floors preserved (floorA true, floorB false).
      assert.equal(h.floorA.visible, true)
      assert.equal(h.floorB.visible, false)
      // Mood radial gradient was painted on the canvas.
      assert.ok(h.canvases[0].ops.some(op => op[0] === 'radialGradient'))
      assert.ok(h.log.some(e => e[0] === 'pauseMotion'))
      assert.ok(h.log.some(e => e[0] === 'eyes.still:enter'))
      assert.ok(h.log.some(e => e[0] === 'eyes.still:exit'))

      // 2) Transparent capture hides floors during studioOnly render and restores them afterwards.
      h.log.length = 0
      const transparent = yield* capture.still({
        camera: {position: [0, 1.5, 2], target: [0, 1.4, 0]},
        width: 256,
        height: 256,
        transparent: true,
        format: 'webp',
        quality: 0.75,
      })
      assert.equal(transparent.format, 'webp')
      const studioRenderCall = h.log.find(e => e[0] === 'stage.render' && e[1]?.studioOnly === true)
      assert.deepEqual(studioRenderCall, ['stage.render', {studioOnly: true}, false, false])
      assert.equal(h.floorA.visible, true)
      assert.equal(h.floorB.visible, false)

      // 3) Solid background composites over transparent WebGL while keeping floors visible for shadows.
      h.log.length = 0
      h.canvases.length = 0
      yield* capture.still({width: 256, height: 256, background: '#202020'})
      const bgRenderCall = h.log.find(e => e[0] === 'stage.render' && e[1]?.studioOnly === true)
      assert.deepEqual(bgRenderCall, ['stage.render', {studioOnly: true}, true, false])
      assert.equal(h.canvases.length, 2)
      assert.deepEqual(h.canvases[1].ops[0], ['fillRect', '#202020', 0, 0, 192, 256])
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Capture.still with settle:false skips hair settle and reports settling:true', async t => {
  globalThis.requestAnimationFrame = fn => {
    queueMicrotask(() => fn(16))
    return 1
  }
  globalThis.cancelAnimationFrame = () => {}
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })

  const h = makeHarness({settling: true})

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const session = yield* EngineSession.EngineSession
      const capture = yield* Capture.Capture
      yield* stage.mount({}, {engine: 'epic'})
      yield* session.initialize(h.initialState)

      const frame = yield* capture.still({settle: false, format: 'jpeg', quality: 0.82})
      assert.equal(frame.format, 'jpeg')
      assert.equal(frame.settling, true)
      assert.equal(h.getSettleSteps(), 0)
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Capture.still restores floors, drawing buffer, and eye playback on render failure rollback', async t => {
  globalThis.requestAnimationFrame = fn => {
    queueMicrotask(() => fn(16))
    return 1
  }
  globalThis.cancelAnimationFrame = () => {}
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })

  const h = makeHarness({failStudioRender: true})

  await Effect.runPromise(
    Effect.gen(function* () {
      const stage = yield* Stage.Stage
      const session = yield* EngineSession.EngineSession
      const capture = yield* Capture.Capture
      yield* stage.mount({}, {engine: 'epic'})
      yield* session.initialize(h.initialState)

      const err = yield* Effect.flip(capture.still({transparent: true, width: 2048, height: 2048}))
      assert.equal(err._tag, 'CaptureError')
      assert.equal(err.reason, 'renderFailed')
      assert.ok(!err.message.includes('webgl context lost'), 'CaptureError must not leak raw cause text')
      // Guaranteed teardown/rollback even after WebGL error:
      assert.equal(h.floorA.visible, true)
      assert.equal(h.floorB.visible, false)
      assert.deepEqual(h.getBufferState(), {bufWidth: 768, bufHeight: 1024, pixelRatio: 2})
      assert.ok(h.log.some(e => e[0] === 'eyes.still:exit'))
    }).pipe(Effect.provide(h.layer)),
  )
})

test('Capture.sheet composes labelled contact sheets and validates inputs', async () => {
  const h = makeHarness()

  await Effect.runPromise(
    Effect.gen(function* () {
      const capture = yield* Capture.Capture

      const sheet = yield* capture.sheet(
        [
          {label: 'front', base64: Capture.encodeBase64(new Uint8Array([9, 8]))},
          {label: 'face', bytes: new Uint8Array([7, 6])},
          {label: 'back', base64: Capture.encodeBase64(new Uint8Array([5, 4]))},
        ],
        {columns: 2, tileWidth: 200, tileHeight: 300},
      )
      // bar = round(300 * 0.07) = 21; rows = ceil(3 / 2) = 2 -> 400 x 642.
      assert.equal(sheet.format, 'png')
      assert.equal(sheet.width, 400)
      assert.equal(sheet.height, 642)
      const ops = h.canvases[0].ops
      assert.deepEqual(ops[0], ['fillRect', '#1c1a18', 0, 0, 400, 642])
      assert.equal(ops.filter(o => o[0] === 'fillText').length, 3)

      const emptyErr = yield* Effect.flip(capture.sheet([], {columns: 1, tileWidth: 100, tileHeight: 100}))
      assert.equal(emptyErr._tag, 'CaptureError')
      assert.equal(emptyErr.reason, 'invalidInput')
    }).pipe(Effect.provide(h.layer)),
  )
})
