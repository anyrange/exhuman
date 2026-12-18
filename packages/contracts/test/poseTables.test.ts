// The pose tables restate what the editor defines in packages/engine/src/extremities/controls.ts
// and packages/engine/src/app/models.ts. This fails when either side drifts.
import {readFileSync} from 'node:fs'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {assert, describe, it} from '@effect/vitest'
import {
  FOOT_CONTROLS,
  FOOT_PRESETS,
  HAND_CONTROLS,
  HAND_PRESETS,
  POSE_JOINTS,
  type DigitControl,
} from '../src/commands/pose.ts'

interface EditorControl {
  readonly id: string
  readonly label: string
  readonly area: string
  readonly group: string
  readonly min: number
  readonly max: number
  readonly unit: string
  readonly kind: string
}

interface EditorDigits {
  readonly digitControls: ReadonlyArray<EditorControl>
  readonly digitPresets: Readonly<
    Record<string, {readonly area: string; readonly values: Readonly<Record<string, number>>}>
  >
}

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const digitsFile = `${repoRoot}packages/engine/src/extremities/controls.ts`
const modelsFile = `${repoRoot}packages/engine/src/app/models.ts`

const presetsFor = (editor: EditorDigits, area: string) =>
  Object.fromEntries(
    Object.entries(editor.digitPresets)
      .filter(([, preset]) => preset.area === area)
      .map(([id, preset]) => [id, preset.values]),
  )

describe('digit tables', () => {
  it("match the editor's hand and foot pose controls and presets", async () => {
    const editor = (await import(pathToFileURL(digitsFile).href)) as EditorDigits
    const controlsFor = (area: string): ReadonlyArray<unknown> =>
      editor.digitControls
        .filter(control => control.area === area && control.kind === 'pose')
        .map(({id, label, group, min, max, unit}) => ({key: id, label, group, min, max, unit}))
    const hands: ReadonlyArray<DigitControl> = HAND_CONTROLS
    assert.deepStrictEqual(hands, controlsFor('Hands'))
    assert.deepStrictEqual(FOOT_CONTROLS, controlsFor('Feet'))
    assert.deepStrictEqual(HAND_PRESETS, presetsFor(editor, 'Hands'))
    assert.deepStrictEqual(FOOT_PRESETS, presetsFor(editor, 'Feet'))
  })
})

describe('joint table', () => {
  it("names the editor's posable joints", () => {
    const source = readFileSync(modelsFile, 'utf8')
    // The engine source is formatted (phase 1a of the port): allow any spacing.
    const block = source.slice(source.search(/epicPoseControls\s*=\s*\[/), source.indexOf('momentumPose'))
    const pairs = [...block.matchAll(/\['([a-z_0-9]+)',\s*'([A-Z][a-z]+)'\]/g)]
    const expected = pairs.flatMap(([, id = '', label = '']) =>
      POSE_JOINTS.some(joint => joint.id === id)
        ? [[id, label]]
        : [
            [`${id}_l`, `Left ${label.toLowerCase()}`],
            [`${id}_r`, `Right ${label.toLowerCase()}`],
          ],
    )
    const rows = (pairs: ReadonlyArray<ReadonlyArray<string>>) => pairs.map(pair => pair.join(': ')).sort()
    assert.deepStrictEqual(rows(POSE_JOINTS.map(joint => [joint.id, joint.label])), rows(expected))
  })
})
