import assert from 'node:assert/strict'
import test from 'node:test'
import * as Effect from 'effect/Effect'
import * as Fiber from 'effect/Fiber'
import * as Layer from 'effect/Layer'
import * as Option from 'effect/Option'
import * as Stream from 'effect/Stream'
import * as Document from '../../src/host/Document.ts'
import * as IdGenerator from '../../src/host/IdGenerator.ts'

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

const syntheticBackend = {
  isRigged: state => state.rig?.version === 1,
  identityKey: state => JSON.stringify({preset: state.preset, targets: state.targets}),
  lockMessage: 'Remove the rig in Pose → Rigging before changing the neutral shape.',
  resetPoint: state => {
    const copy = structuredClone(state)
    delete copy.viewpoint
    return {state: copy}
  },
}

const testLayer = Document.layerWith(syntheticBackend).pipe(Layer.provide(IdGenerator.testLayer))

test('Document initializes via IdGenerator, strips viewpoint, and emits SubscriptionRef changes', async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document

      // Uninitialized reads fail cleanly with EditRejected.
      const uninit = yield* Effect.flip(doc.current)
      assert.equal(uninit._tag, 'EditRejected')
      assert.equal(uninit.reason, 'uninitialized')

      const initial = makeState({
        viewpoint: {position: [0, 1, 3], target: [0, 1, 0], crop: 'full', side: 'both'},
      })
      const prepared = yield* doc.initialize(initial, {fresh: true})
      assert.equal(prepared.state.hairHistoryId, 'test-1')
      assert.equal(prepared.state.viewpoint, undefined)
      assert.deepEqual(prepared.viewpoint, {position: [0, 1, 3], target: [0, 1, 0], crop: 'full', side: 'both'})
      assert.equal(prepared.origin?.fresh, true)
      assert.equal(yield* doc.revision, 0)

      // Subscribe to changes stream: receives current ('init') + next two mutations.
      const fiber = yield* Effect.forkChild(Stream.runCollect(Stream.take(doc.changes, 3)))
      yield* Effect.yieldNow

      const r1 = yield* doc.edit(s => {
        s.pose = 'contrapposto'
      })
      assert.equal(r1.changed, true)
      assert.equal(r1.revision, 1)

      const r2 = yield* doc.edit(s => {
        s.look.skin = '#ffffff'
      })
      assert.equal(r2.changed, true)
      assert.equal(r2.revision, 2)

      const events = [...(yield* Fiber.join(fiber))]
      assert.deepEqual(
        events.map(e => [e.kind, e.revision]),
        [
          ['init', 0],
          ['edit', 1],
          ['edit', 2],
        ],
      )
    }).pipe(Effect.provide(testLayer)),
  )
})

test('Document edit supports drag/commit, no-op detection, measure/creatorFit, rig lock, and rollback', async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      yield* doc.initialize(
        makeState({
          layers: [{region: 'Torso', type: 'Both', sources: [{key: 'asian', weight: 0.5}], sealed: false}],
          targets: {0: 170},
          ranges: {creatorFit: true},
          solved: [1, 2, 3],
        }),
      )

      // Drag phase keeps pending checkpoint open and does not push undo yet.
      const drag = yield* doc.edit(
        s => {
          s.pose = 'a'
        },
        {phase: 'drag'},
      )
      assert.equal(drag.ended, false)
      assert.equal(drag.changed, false)
      assert.ok(doc.pendingSync() !== null)
      assert.deepEqual(yield* doc.historyDepth, {undo: 0, redo: 0})

      // Commit ends the pending edit and records one undo entry from before drag.
      const commit = yield* doc.edit(
        s => {
          s.pose = 'contrapposto'
        },
        {phase: 'commit'},
      )
      assert.equal(commit.ended, true)
      assert.equal(commit.changed, true)
      assert.equal(commit.revision, 1)
      assert.equal(doc.pendingSync(), null)
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // No-op edit does not bump revision or push undo.
      const noop = yield* doc.edit(() => {})
      assert.equal(noop.changed, false)
      assert.equal(noop.revision, 1)
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Measure edit clears solved, seals active blend layer, and restores solved from raw when creatorFit clears targets.
      yield* doc.edit(
        s => {
          s.targets = {}
        },
        {
          measure: true,
          scene: true,
          afterWrite: s => {
            assert.equal(s.solved, null)
            assert.equal(s.layers[0].sealed, true)
            return new Float32Array([4, 5, 6])
          },
        },
      )
      const afterMeasure = yield* doc.current
      assert.deepEqual(afterMeasure.solved, [4, 5, 6])

      // Rollback on write failure restores previous state and invokes onRollback.
      let rolledBack = false
      const writeErr = yield* Effect.flip(
        doc.edit(
          s => {
            s.pose = 'broken'
            throw Error('secret-write-error')
          },
          {
            onRollback: () => {
              rolledBack = true
            },
          },
        ),
      )
      assert.equal(writeErr._tag, 'EditRejected')
      assert.equal(writeErr.reason, 'writeFailed')
      assert.ok(!writeErr.message.includes('secret-write-error'))
      assert.equal(rolledBack, true)
      assert.equal((yield* doc.current).pose, 'contrapposto')

      // Rollback on afterWrite failure restores state and clears pending.
      let applyRolledBack = false
      const applyErr = yield* Effect.flip(
        doc.edit(
          s => {
            s.pose = 'invalid'
          },
          {
            afterWrite: () => {
              throw Error('draw failed')
            },
            onRollback: () => {
              applyRolledBack = true
            },
          },
        ),
      )
      assert.equal(applyErr._tag, 'EditRejected')
      assert.equal(applyErr.reason, 'applyFailed')
      assert.equal(applyRolledBack, true)
      assert.equal((yield* doc.current).pose, 'contrapposto')

      // Rig lock blocks neutral identity changes and rolls back cleanly.
      yield* doc.edit(s => {
        s.rig = {version: 1, mode: 'joints', signature: 'a'.repeat(64)}
      })
      const locked = yield* Effect.flip(
        doc.edit(s => {
          s.targets = {1: 65}
        }),
      )
      assert.equal(locked._tag, 'RigLocked')
      assert.equal(locked.operation, 'edit')
      assert.equal(locked.message, syntheticBackend.lockMessage)
      assert.deepEqual((yield* doc.current).targets, {})
    }).pipe(Effect.provide(testLayer)),
  )
})

test('Document replace, restore, undo, and redo maintain history, cap at 90, and roll back failures', async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const doc = yield* Document.Document
      yield* doc.initialize(makeState({preset: 'neutral', pose: 'relaxed'}))

      // Undo/redo on empty stacks return Option.none().
      assert.equal(Option.isNone(yield* doc.undo()), true)
      assert.equal(Option.isNone(yield* doc.redo()), true)

      // Replace pushes previous checkpoint to undo and clears redo.
      const appliedPresets = []
      const repRev = yield* doc.replace(makeState({preset: 'asian', pose: 'a'}), {
        apply: prepared =>
          Effect.sync(() => {
            appliedPresets.push({preset: prepared.state.preset, fit: prepared.fit})
          }),
      })
      assert.equal(repRev, 1)
      assert.equal((yield* doc.current).preset, 'asian')
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Undo restores previous preset with fit=true (preset changed).
      const undone = yield* doc.undo({
        apply: prepared =>
          Effect.sync(() => {
            appliedPresets.push({preset: prepared.state.preset, fit: prepared.fit})
          }),
      })
      assert.equal(Option.isSome(undone), true)
      assert.equal((yield* doc.current).preset, 'neutral')
      assert.deepEqual(yield* doc.historyDepth, {undo: 0, redo: 1})
      assert.equal(appliedPresets.at(-1).fit, true)

      // Failed redo rolls back state and preserves stacks intact.
      let rollbackCalled = false
      const failedRedo = yield* Effect.flip(
        doc.redo({
          apply: () => Effect.fail(Error('stage failure')),
          rollback: () =>
            Effect.sync(() => {
              rollbackCalled = true
            }),
        }),
      )
      assert.equal(failedRedo._tag, 'EditRejected')
      assert.equal(failedRedo.reason, 'travelFailed')
      assert.equal(rollbackCalled, true)
      assert.equal((yield* doc.current).preset, 'neutral')
      assert.deepEqual(yield* doc.historyDepth, {undo: 0, redo: 1})

      // Successful redo advances back to 'asian'.
      const redone = yield* doc.redo()
      assert.equal(Option.isSome(redone), true)
      assert.equal((yield* doc.current).preset, 'asian')
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Declined replace fails with replaceDeclined without modifying state or history.
      const declined = yield* Effect.flip(
        doc.replace(makeState({preset: 'neutral'}), {
          confirm: () => Effect.succeed(false),
        }),
      )
      assert.equal(declined._tag, 'EditRejected')
      assert.equal(declined.reason, 'replaceDeclined')
      assert.equal((yield* doc.current).preset, 'asian')

      // Failed replace rolls back state and undo/redo stacks (even on newProject).
      const failedNew = yield* Effect.flip(
        doc.replace(makeState({preset: 'neutral'}), {
          newProject: true,
          apply: () => Effect.fail(Error('broken project')),
        }),
      )
      assert.equal(failedNew._tag, 'EditRejected')
      assert.equal(failedNew.reason, 'replaceFailed')
      assert.equal((yield* doc.current).preset, 'asian')
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Exact restore preserves hairHistoryId in origin and does not mutate undo/redo stacks.
      const restoreTarget = makeState({preset: 'neutral', pose: 'study', hairHistoryId: 'persisted-hair-scope'})
      let restoredPrepared = null
      yield* doc.restore(restoreTarget, {
        apply: prepared =>
          Effect.sync(() => {
            restoredPrepared = prepared
          }),
      })
      assert.equal(restoredPrepared.restore, true)
      assert.equal(restoredPrepared.fit, true)
      assert.equal(restoredPrepared.state.hairHistoryId, 'persisted-hair-scope')
      assert.equal(restoredPrepared.origin?.state?.hairHistoryId, 'persisted-hair-scope')
      assert.deepEqual(yield* doc.historyDepth, {undo: 1, redo: 0})

      // Snapshot attaches viewpoint and solved raw vector when requested.
      yield* doc.edit(s => {
        s.targets = {0: 175}
      })
      const snap = yield* doc.snapshot({
        includeView: true,
        saveView: () => ({position: [1, 2, 3], target: [0, 1, 0], crop: 'head', side: 'both'}),
        solvedRaw: new Float32Array([7, 8, 9]),
      })
      assert.deepEqual(snap.solved, [7, 8, 9])
      assert.deepEqual(snap.viewpoint, {position: [1, 2, 3], target: [0, 1, 0], crop: 'head', side: 'both'})

      // History stack is capped at 90 entries.
      for (let i = 0; i < 100; i++) {
        yield* doc.edit(s => {
          s.name = 'Edit ' + i
        })
      }
      assert.deepEqual(yield* doc.historyDepth, {undo: 90, redo: 0})
    }).pipe(Effect.provide(testLayer)),
  )
})
