// The names an agent can pick from, read from the engine's own tables: what `exh guide`, `exh search`,
// `exh describe` and the error messages know without a daemon. Only names, labels and ranges that are
// code of this repository go in, and no module that reads the installed files is imported: the body
// controls, the studio grooms, the Idle clip and the eye presets belong to the installed character, so
// apps/server/src/catalog.ts names those by hand.
import {
  BEARD_STYLE_NAMES,
  BEARD_ZONES,
  FIT_RANGES,
  FOOT_PRESETS,
  GROOM_RANGES,
  HAND_PRESETS,
  LASH_DEFAULTS,
  LIGHT_CONTROLS,
  NAMED_VIEW_NAMES,
  POSE_JOINTS,
} from '../packages/contracts/src/index.ts'

interface Control {
  id: string
  label: string
  group?: string
  min?: number
  max?: number
}
type Choice = [id: string, name: string, about?: string]
type Row = [key: string, label: string, group: string, min?: number, max?: number]

const engine = (file: string): Promise<any> => import(new URL(`../packages/engine/src/${file}`, import.meta.url).href)

const row = ({id, label, min, max}: Control, group: string): Row =>
  min === undefined || max === undefined ? [id, label, group] : [id, label, group, min, max]
const rows = (list: ReadonlyArray<Control>, group?: string) => list.map(c => row(c, group ?? c.group ?? ''))
const named = (table: Record<string, string>): Choice[] => Object.entries(table).map(([id, name]) => [id, name])
const ids = (list: Iterable<string>): Choice[] => [...list].map(id => [id, id])

const ranges = (table: Readonly<Record<string, readonly [number, number]>>, group: string): Row[] =>
  Object.entries(table).map(([key, [min, max]]) => [key, key, group, min, max])
const percent = (keys: ReadonlyArray<string>, group: string): Row[] => keys.map(key => [key, key, group, 0, 100])

export async function catalog() {
  const [
    head,
    starter,
    jewelry,
    wardrobe,
    night,
    notes,
    curves,
    skin,
    light,
    breasts,
    glutes,
    digits,
    eyes,
    complexion,
    accents,
    pose,
    makeup,
    motion,
  ] = await Promise.all(
    [
      'head/catalog.ts',
      'content/starter.ts',
      'clothing/definitions.ts',
      'clothing/wardrobe.ts',
      'content/night.ts',
      'commands/garment-notes.ts',
      'hair-studio/curves.ts',
      'skin/parameters.ts',
      'studio/rig-light.ts',
      'epic/breasts.ts',
      'epic/glutes.ts',
      'extremities/controls.ts',
      'portrait/eye-fields.ts',
      'portrait/complexion.ts',
      'portrait/accents.ts',
      'posing/names.ts',
      'portrait/makeup.ts',
      'motion/recipes.ts',
    ].map(engine),
  )
  const {anatomy} = await engine('head/anatomy.ts')
  const digit = (area: string, kind: string) =>
    rows(digits.digitControls.filter((c: any) => c.area === area && c.kind === kind))
  return {
    choices: {
      hairstyles: named(curves.cuts),
      garments: [...starter.starter.garments, ...jewelry.includedAccessories.designs].map(({id, name, slot}: any) => [
        id,
        name,
        notes.garmentNotes[id] ?? slot ?? '',
      ]),
      looks: night.nightLooks.map(({name, ids}: any) => [name.toLowerCase(), name, ids.join(', ')]),
      poses: pose.poseChoices(pose.poses).map(([id, name]: [string, string]) => [id, name]),
      expressions: Object.entries(head.expressionPresets).map(([id, e]: [string, any]) => [id, e.label ?? id]),
      clips: Object.entries(motion.recipes).map(([id, clip]: [string, any]) => [id, id, clip.about ?? '']),
      skins: named(skin.skinLibrary),
      tones: skin.tones.map((color: string, i: number) => [String(i), color]),
      finishes: ids(Object.keys(skin.finishes)),
      lights: Object.entries(light.moods).map(([id, mood]: [string, any]) => [id, mood.name ?? id]),
      lashes: [...head.lashes.map((l: any) => [l.id, l.label]), ['none', 'None']],
      handPresets: ids(Object.keys(HAND_PRESETS)),
      footPresets: ids(Object.keys(FOOT_PRESETS)),
      fabrics: ids(Object.keys(wardrobe.fabrics)),
      beards: ids(BEARD_STYLE_NAMES),
      views: ids(NAMED_VIEW_NAMES.filter(name => name !== 'threeQuarter')),
      joints: POSE_JOINTS.map(({id, label}) => [id, label]),
      makeupEyes: ids(makeup.makeupTypes.Eyes),
      makeupBlush: ids(makeup.makeupTypes.Blush),
      makeupLips: ids(makeup.makeupTypes.Lips),
    } as Record<string, Choice[]>,
    controls: {
      'face.set': [
        ...rows(head.controls),
        ...Object.entries(anatomy).flatMap(([group, list]) =>
          rows(
            (list as Control[]).map(c => ({...c, min: -100, max: 100})),
            `${group} anatomy`,
          ),
        ),
      ],
      'face.expression': rows(head.expressions),
      'body.detail breasts': rows(breasts.breastControls, 'breasts'),
      'body.detail glutes': rows(glutes.gluteControls, 'glutes'),
      'skin.set': skin.skinGroups.flatMap(({name, controls}: any) => rows(controls, name)),
      'eyes.set': Object.values(eyes.eyeFields).map((c: any) =>
        typeof c.default === 'string' ? [c.id, c.label, 'color'] : row(c, 'Eyes'),
      ),
      'lips.set': [...complexion.appearanceControls, ...accents.accents.map((c: any) => ({...c, min: 0, max: 100}))]
        .filter((c: any) => c.group === 'Lips')
        .map((c: any) => (c.type === 'color' ? [c.id, c.label, 'color'] : row(c, 'Lips'))),
      'hands.set': digit('Hands', 'pose'),
      'hands.set shape': digit('Hands', 'shape'),
      'feet.set': digit('Feet', 'pose'),
      'feet.set shape': digit('Feet', 'shape'),
      'clothing.fit': ranges(FIT_RANGES, 'fit'),
      'hair.groom': ranges(GROOM_RANGES, 'groom'),
      'beard.set': percent(BEARD_ZONES, 'zones'),
      'stubble.set': percent(BEARD_ZONES, 'zones'),
      'face.smooth': percent((await engine('head/smoothing.ts')).smoothRegions, 'areas'),
      'scene.light': Object.entries(LIGHT_CONTROLS).map(([key, c]) => [key, c.label, c.unit, c.min, c.max]),
      'lashes.set': Object.keys(LASH_DEFAULTS).map(key => [key, key, 'Lashes', 0, 1]),
    } as Record<string, Row[]>,
  }
}

/** One row per line: a changed name is a changed line. */
export const catalogText = (value: Awaited<ReturnType<typeof catalog>>) => {
  const table = (rows: object) =>
    Object.entries(rows)
      .map(
        ([key, list]) =>
          `    ${JSON.stringify(key)}: [\n${list.map((r: unknown) => `      ${JSON.stringify(r)}`).join(',\n')}\n    ]`,
      )
      .join(',\n')
  return `{\n  "choices": {\n${table(value.choices)}\n  },\n  "controls": {\n${table(value.controls)}\n  }\n}\n`
}
