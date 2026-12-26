import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, withDefault} from '../primitives.ts'

/** The parts of a declared character in the order they are applied, with what each one takes. */
export const CHARACTER_SECTIONS = {
  preset: '"asian" (Petite) or "neutral": the starting body. Another one than now starts the character over.',
  name: 'Text.',
  body: '{waist: 64, height: 172, ...} in cm, keys and ranges of body.params. Each is pinned; null unpins it. pin: ["hip"] holds others where they are. breasts, glutes: {size: 10, left: {...}, right: {...}}.',
  face: '{noseLength: 20, jawWidth: -10, ...} -100..100, keys of face.params (shape and anatomy). left: {...}, right: {...} for one side (anatomy rows). smooth: 40 or {cheeks, chin, forehead}. age: 60 (years, 18..90) or {years, lines, texture, tone, shape} (face.age). photo: "face.png" sculpts it after a portrait (face.likeness).',
  skin: '{color: "#c68e6e" as seen in a picture, or tone: 0..15 or a raw pigment, marks: [{x, y, size, depth}], photo: "face.png" for own freckles and blush (skin.photo), finish: "Dewy", library, skinFreckles: 30, ...} keys of look.params skin.',
  eyes: '{preset: 3} (catalog.list eyes) or {eyeColor: "#3b6a8a", eyePupil: 35, left: {...}, right: {...}} keys of look.params eyes.',
  brows: '{color, density, length, softness, lift}.',
  lashes: '{shape: "LongCurl", color, Curl: 0.7, ...} keys of hair.params lashes.',
  lips: '{lipColor: "#a0675f", lipTint: 10, lipGloss: 20, ...} keys of look.params lips.',
  makeup:
    '{Foundation, Eyes, Blush, Lips}: each "none" or its fields, e.g. Lips: {Type: "Natural", Color: "#8a2b35", Opacity: 0.6}.',
  hair: '"none", a style, or {style, color, rootColor, rootLength, rootFeather, accent, streaks, renderMode, groom: {length: 110, ...}, fringe: {...}, sides: {...}, back: {...}} (hair.groom).',
  beard:
    '"none", a style, or {style, length, mustacheLength, density, color, curl, gray, mustache, soul, chin, jaw, cheeks, neck}.',
  stubble: '"none" or {amount, scalp, color, mustache, soul, chin, jaw, cheeks, neck}.',
  outfit:
    'The whole list of garments: ids, or {garment, color, fabric, fit: {...}, material: {...}, regions: {sleeves: {color, fabric, fit, material}}, visible, side}. Keys of clothing.params. What is not listed is taken off.',
  pose: 'A pose, or {pose, amount, correctives, joints: {head: [0, 10, 0], hand_l: {rotation, translation}}}.',
  hands:
    'A preset, or {preset, polish: "#b3123a", nails: {length, opacity, gloss}, grip: 20, ..., left: ..., right: ...} (hands.set).',
  feet: 'A preset, or {preset, polish, toeCurl: 10, ..., left: ..., right: ...} (feet.set).',
  expression: 'A preset, or {preset, gaze: [0.2, 0], browRaise: 0.4, ...} keys of face.params expression.',
  scene: '{light: "daylight", backdrop: "#202020" or "none", floor, exposure: 0.2, ...} keys of scene.params.',
} as const
export type CharacterSection = keyof typeof CHARACTER_SECTIONS
export const CHARACTER_SECTION_NAMES = Object.keys(CHARACTER_SECTIONS) as ReadonlyArray<CharacterSection>

const Declared = Schema.Record(Schema.String, Schema.Unknown)

export const character = defineCommand({
  name: 'character',
  group: 'character',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: false,
  summary: 'Declare the wanted character as plain data; only what differs from the current one is changed.',
  description: [
    'In a script: character({...}). The whole object is checked first and every mistake is reported at once, with its path.',
    'Applying the same object again changes nothing. What you leave out stays as it is, except in outfit, which is the whole list.',
    'null puts a value back to its default. `character.get` prints the current character in this form.',
    'Sections:',
    ...Object.entries(CHARACTER_SECTIONS).map(([name, takes]) => `- ${name}: ${takes}`),
  ].join('\n'),
  input: Schema.Struct({character: Declared.annotate({description: 'The sections, as listed in the description'})}),
  output: Schema.Struct({
    changes: Schema.Array(Schema.String).annotate({description: 'What was changed, e.g. "body.waist: 70 → 64"'}),
    notes: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  assignments: 'character',
  examples: [
    {
      cli: `--session hero character '--character={"body":{"waist":64},"hair":{"style":"lob","color":"#3b2417"},"outfit":["plainTee","trousers"]}'`,
      input: {
        character: {body: {waist: 64}, hair: {style: 'lob', color: '#3b2417'}, outfit: ['plainTee', 'trousers']},
      },
    },
  ],
})

export const characterGet = defineCommand({
  name: 'character.get',
  group: 'character',
  scope: 'session',
  runsIn: 'daemon',
  readOnly: true,
  summary: 'The current character as the object `character` takes: start from it, edit it, run it.',
  description:
    'Lists what differs from the defaults, and always the preset, the outfit and the pose. --out writes a script (`character({...})`) for `exh run`.',
  input: Schema.Struct({
    sections: Schema.optionalKey(
      Schema.Array(Schema.Literals(CHARACTER_SECTION_NAMES)).annotate({description: 'Only these sections'}),
    ),
    out: Schema.optionalKey(FilePath.annotate({description: 'Write it as a script to this .js file'})),
  }),
  output: Schema.Struct({
    character: Schema.optionalKey(Declared),
    path: Schema.optionalKey(Schema.String),
    notes: Schema.optionalKey(
      Schema.Array(Schema.String).annotate({description: 'What this form cannot hold, such as sculpting'}),
    ),
  }),
  positional: ['sections'],
  examples: [
    {cli: '--session hero character.get'},
    {cli: '--session hero character.get body,outfit'},
    {cli: '--session hero character.get --out hero.js'},
  ],
})

const Values = Schema.Record(Schema.String, Schema.Finite)

export const characterVary = defineCommand({
  name: 'character.vary',
  group: 'character',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: 'Make another person out of this one: a seeded change of body and face, for a crowd or a family.',
  description: [
    'The same character, seed and options give the same person. undo brings the one before back.',
    'Features move together: a wide face has a wide jaw, a heavier body fuller cheeks. Pinned measurements stay.',
    'For a crowd, start each one from the same character: snapshot.create base, then character.vary 1, render,',
    'snapshot.restore base, character.vary 2, ... Skin, hair and clothes stay; change them with their own commands.',
  ].join('\n'),
  input: Schema.Struct({
    seed: Schema.Int.check(Schema.isBetween({minimum: 0, maximum: 0xffffffff})).annotate({
      description: 'Any whole number: another one is another person',
    }),
    strength: Schema.Finite.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(1))
      .annotate({description: 'How far from this one, up to 1'})
      .pipe(withDefault(0.65)),
    scope: Schema.Literals(['both', 'body', 'face']).pipe(withDefault('both')),
    keep: Schema.Array(Schema.String)
      .annotate({description: 'Keys of body.params and face.params that stay, e.g. height,noseLength'})
      .pipe(withDefault([])),
    ranges: Schema.Record(Schema.String, Schema.Tuple([Schema.Finite, Schema.Finite]))
      .annotate({description: 'Key → [from, to]: draw this control between the two, pinned or not'})
      .pipe(withDefault({})),
  }),
  output: Schema.Struct({seed: Schema.Int, body: Values, face: Values}),
  positional: ['seed'],
  examples: [
    {cli: '--session hero character.vary 17'},
    {cli: `--session hero character.vary 17 --strength 0.4 --keep height --ranges '{"fat":[0,1.5]}'`},
  ],
})

export const characterCommands = [character, characterGet, characterVary] as const
