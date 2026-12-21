import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Layer from 'effect/Layer'
import * as Stream from 'effect/Stream'
import * as AssetStore from '../../src/host/AssetStore.ts'
import * as BodySolver from '../../src/host/BodySolver.ts'
import * as EngineRuntime from '../../src/host/EngineRuntime.ts'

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
    look: {skin: '#c89173'},
    ...overrides,
  }
}

function makeHarness({athletic = new Uint8Array([9, 9]), attachments = new Map()} = {}) {
  let creatorEnabled = 0
  let prepareLookCalls = 0
  let readIdentityCalls = 0
  let lastCalculateArgs = null
  let lastRangesArgs = null

  const root = {
    engine: 'epic',
    controls: [{id: 0, group: 'Global', label: 'Height', metric: true, min: 150, max: 200}],
    poses: {relaxed: 'Relaxed', a: 'A'},
    head: {
      direct: true,
      async enableCreator() {
        creatorEnabled++
      },
      measure: () => [],
    },
    native: {
      ranges(opts) {
        lastRangesArgs = opts
        return [{min: 150, max: 200}]
      },
    },
    designRest(id) {
      return {
        raw: new Float32Array([1, 2, 3]),
        x: new Float32Array([0.1, 0.2]),
        positions: new Float32Array([0, 0, 0]),
        joints: new Float32Array([0, 1, 0]),
        rotations: new Float32Array([0, 0, 0, 1]),
        id,
      }
    },
    evaluate(targets, pose, extra) {
      return {
        raw: new Float32Array([10, 20, 30]),
        values: [170],
        positions: new Float32Array([0, 0, 0]),
        joints: new Float32Array([0, 1, 0]),
        restJoints: new Float32Array([0, 1, 0]),
        targets,
        pose,
        extra,
      }
    },
  }

  const library = {
    groups: ['Whole', 'Torso'],
    regions: ['Legs'],
    async load(id) {
      return {
        id,
        name: 'Preset ' + id,
        kind: 'preset',
        scale: 1.05,
        raw: new Float32Array([3, 4, 5]),
        prior: [0.3, 0.4],
        evaluate: (targets, pose, extra) => ({
          ...root.evaluate(targets, pose, extra),
          values: [175],
          fromPreset: id,
        }),
      }
    },
    fromFrame(frame, meta) {
      return {
        id: meta.id,
        name: meta.name,
        kind: 'blend',
        scale: meta.scale ?? 1,
        raw: frame.raw,
        prior: [0, 0],
        evaluate: root.evaluate,
      }
    },
    blend(base, sources, op) {
      const w = sources.reduce((sum, s) => sum + s.weight, 0)
      return {
        ...base,
        kind: 'blend',
        scale: 1 + w * 0.1,
        raw: new Float32Array([base.raw[0] + w, base.raw[1], base.raw[2]]),
        prior: [w],
        evaluate: (targets, pose, extra) => ({
          ...root.evaluate(targets, pose, extra),
          values: [170 + w * 10],
          blendedRegion: op.region,
        }),
      }
    },
    previewBlend(_base, _file, _frame, _donors, op) {
      return sources => ({
        raw: new Float32Array([99]),
        values: [180],
        positions: new Float32Array([0, 0, 0]),
        joints: new Float32Array([0, 1, 0]),
        restJoints: new Float32Array([0, 1, 0]),
        previewRegion: op.region,
        previewWeight: sources[0]?.weight ?? 0,
      })
    },
  }

  const runtime = {root, library, athletic}

  const stubAssets = Layer.succeed(
    AssetStore.AssetStore,
    AssetStore.AssetStore.of({
      tables: Effect.succeed({stub: true}),
      packageFile: () => Effect.succeed(new Uint8Array([1, 2, 3])),
      get: id =>
        attachments.has(id)
          ? Effect.succeed(new Uint8Array(attachments.get(id)))
          : Effect.fail(new AssetStore.AttachmentError({operation: 'get', cause: Error('missing ' + id)})),
      put: () => Effect.fail(new AssetStore.AttachmentError({operation: 'put', cause: Error('unused')})),
    }),
  )

  const stubRuntime = Layer.succeed(
    EngineRuntime.EngineRuntime,
    EngineRuntime.EngineRuntime.of({
      load: () => Effect.succeed(runtime),
      progress: Stream.empty,
    }),
  )

  const backend = {
    athleticKey: 'builtin:athletic',
    calculate(body, state, extra) {
      lastCalculateArgs = {body, state, extra}
      return body.evaluate(state.targets, state.pose, extra)
    },
    presetsFor: () => ['asian', 'neutral'],
    labelOf: id => (id === 'asian' ? 'Petite' : 'Neutral'),
    hasRegions: head => Boolean(head?.regions),
    async readIdentity(_root, kind, bytes, meta) {
      readIdentityCalls++
      return {
        id: meta?.id ?? kind,
        name: meta?.name ?? kind,
        kind: meta?.format === 'creator-body' ? 'archive' : 'fixed',
        scale: 1.02,
        fixed: meta?.format !== 'creator-body',
        raw: new Float32Array([bytes[0] ?? 1]),
        prior: [0.5],
        evaluate: root.evaluate,
      }
    },
    async prepareLook() {
      prepareLookCalls++
    },
    measurements: ({s, model, bounds}) => `pose=${s.pose},h=${model?.values?.[0]},min=${bounds['0']?.min}`,
  }

  const layer = BodySolver.layerWith(backend).pipe(Layer.provide(Layer.merge(stubAssets, stubRuntime)))
  return {
    layer,
    stats: () => ({creatorEnabled, prepareLookCalls, readIdentityCalls, lastCalculateArgs, lastRangesArgs}),
  }
}

test('BodySolver opens identities, caches attachments, enforces athletic requirement, and solves synchronously', async () => {
  const attachments = new Map([['body-1', new Uint8Array([42, 43])]])
  const harness = makeHarness({attachments})

  await Effect.runPromise(
    Effect.gen(function* () {
      const solver = yield* BodySolver.BodySolver

      // Basic preset open + synchronous solve + ranges + measurements.
      const state = makeState({preset: 'neutral'})
      const identity = yield* solver.open(state)
      assert.equal(identity.engine, 'epic')
      assert.equal(identity.file, null)
      assert.equal(identity.fixed, false)
      assert.equal(harness.stats().prepareLookCalls, 1)
      assert.equal(harness.stats().creatorEnabled, 0)

      const frame = solver.solve(identity, state, {follow: true})
      assert.deepEqual(frame.values, [170])
      assert.equal(harness.stats().lastCalculateArgs.extra.continueFit, true)

      const bounds = solver.ranges(identity, state, frame)
      assert.deepEqual(bounds, [{min: 150, max: 200}])
      assert.equal(solver.measurements(identity, state, frame, bounds), 'pose=relaxed,h=170,min=150')

      // Choices expose Athletic when runtime.athletic is present.
      assert.deepEqual(solver.presetChoices('epic'), [
        ['asian', 'Petite'],
        ['neutral', 'Neutral'],
      ])
      assert.deepEqual(solver.blendChoices(identity.runtime, 'epic')[0], ['builtin:athletic', 'Athletic'])

      // Body attachment uses AssetStore.get, caches by id, enables creator head, and sets activeFile scale in ranges.
      const attachedState = makeState({
        attachments: {body: {id: 'body-1', name: 'scan.body', format: 'creator-body'}},
      })
      const id1 = yield* solver.open(attachedState)
      const id2 = yield* solver.open(attachedState)
      assert.equal(id1.file, id2.file)
      assert.equal(harness.stats().readIdentityCalls, 1)
      assert.equal(harness.stats().creatorEnabled, 2)
      const frame2 = solver.solve(id1, attachedState)
      solver.ranges(id1, attachedState, frame2)
      assert.equal(harness.stats().lastRangesArgs.scale, 1.02)
      assert.equal(harness.stats().lastRangesArgs.height, 170)
    }).pipe(Effect.provide(harness.layer)),
  )
})

test('BodySolver rejects missing athletic data and validates regional blend plans', async () => {
  const noAthletic = makeHarness({athletic: null})

  await Effect.runPromise(
    Effect.gen(function* () {
      const solver = yield* BodySolver.BodySolver

      const muscleErr = yield* Effect.flip(
        solver.open(makeState({detail: {muscleDefinition: 0.5}})),
      )
      assert.equal(muscleErr._tag, 'IdentityError')
      assert.equal(muscleErr.reason, 'athleticMissing')

      const badRegion = yield* Effect.flip(
        solver.open(
          makeState({
            layers: [{region: 'Nonexistent', type: 'Both', sources: [{key: 'asian', weight: 0.5}]}],
          }),
        ),
      )
      assert.equal(badRegion._tag, 'IdentityError')
      assert.equal(badRegion.reason, 'invalidBlend')

      const badWeight = yield* Effect.flip(
        solver.open(
          makeState({
            layers: [{region: 'Torso', type: 'Both', sources: [{key: 'asian', weight: 2}]}],
          }),
        ),
      )
      assert.equal(badWeight._tag, 'IdentityError')
      assert.equal(badWeight.reason, 'invalidBlendWeight')

      const unknownDonor = yield* Effect.flip(
        solver.open(
          makeState({
            layers: [{region: 'Torso', type: 'Both', sources: [{key: 'unknown-preset', weight: 0.4}]}],
          }),
        ),
      )
      assert.equal(unknownDonor._tag, 'IdentityError')
      assert.equal(unknownDonor.reason, 'unknownBlendSource')

      // Valid regional blend plans, solves blended geometry, and supports live blend preview.
      const blendState = makeState({
        layers: [{region: 'Torso', type: 'Both', sources: [{key: 'asian', weight: 0.5}]}],
      })
      const blendedId = yield* solver.open(blendState)
      assert.ok(blendedId.blendPlan !== null)
      const frame = solver.solve(blendedId, blendState)
      assert.equal(frame.blendedRegion, 'Torso')
      assert.deepEqual(frame.values, [175])

      const preview = {render: () => frame}
      const previewed = solver.solve(blendedId, blendState, {blendPreview: preview})
      assert.equal(previewed.blendedRegion, 'Torso')
      assert.equal(preview.plan, blendedId.blendPlan)
      const fastPreview = solver.solve(blendedId, blendState, {blendPreview: preview})
      assert.equal(fastPreview.previewRegion, 'Torso')
      assert.equal(fastPreview.previewWeight, 0.5)
    }).pipe(Effect.provide(noAthletic.layer)),
  )
})
