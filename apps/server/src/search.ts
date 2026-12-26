// `exh search <words>`: from plain words to the call that does it. The index is the command list, the
// catalog and the recipes below, so it needs neither a daemon nor the character files.
import type {CliCommand} from '@exhuman/contracts'
import {parseCommandArgs, splitGlobals} from './argv.ts'
import {callText, type Input, type Surface} from './call.ts'
import {
  BODY_CONTROLS,
  choices,
  choiceKind,
  CHOICE_FIELDS,
  CONTROL_TABLES,
  controlTable,
  type Control,
} from './catalog.ts'
import {colorNamed, isColorName} from './colors.ts'
import {range} from './help.ts'
import {commandNamed, commands} from './manifest.ts'

export interface Hit {
  readonly command: string
  readonly input: Input
  readonly about: string
}

interface Entry extends Hit {
  /** Words in the name of the thing. */
  readonly name: ReadonlySet<string>
  /** Words that describe it. */
  readonly text: ReadonlySet<string>
  /** Added to the score of a match: what people usually mean comes first. */
  readonly weight: number
  /** The value to suggest when the words ask for more or for less of a control. */
  readonly more?: Input
  readonly less?: Input
  /** The id a catalog entry stands for. */
  readonly id?: string
  /** The call is an example of the command, not the answer to the words. */
  readonly sample?: true
}

/** What people ask for that takes a value or two to say. Words first, then the call. */
const RECIPES: ReadonlyArray<readonly [words: string, command: string, input: Input, about: string]> = [
  [
    'bangs fringe short forehead hair',
    'hair.groom',
    {values: {length: 70}, zone: 'fringe'},
    'fringe length, 35..160 % of the cut; `shag` and `bob` have one',
  ],
  [
    'fade taper undercut short sides barber men haircut',
    'hair.groom',
    {values: {taper: 75}},
    'shorter toward the nape and the ears, 0..100',
  ],
  [
    'buzz cut buzzcut shaved head crew very short hair',
    'stubble.set',
    {scalp: 70},
    'hair shade on the scalp; use with hair.set none, or a short cut and taper',
  ],
  ['bald no hair remove hair hairless', 'hair.set', {style: 'none'}, 'removes the hair'],
  ['wavy curly hair curl frizzy', 'hair.groom', {values: {curl: 60}}, 'curl of the current cut, 0..100'],
  ['long hair longer hair length', 'hair.groom', {values: {length: 140}}, 'length of the current cut, 35..160 %'],
  ['short hair shorter hair length', 'hair.groom', {values: {length: 60}}, 'length of the current cut, 35..160 %'],
  [
    'volume thick hair fuller hair big hair puffy',
    'hair.groom',
    {values: {volume: 50}},
    'lift of the current cut, -30..100',
  ],
  ['parting hair part side middle', 'hair.groom', {values: {part: 60}}, '-100 left, 0 middle, 100 right'],
  ['shiny hair glossy gloss', 'hair.groom', {values: {gloss: 80}}, 'shine of the hair, 0..100'],
  [
    'hair color dye tint',
    'hair.color',
    {color: '#7b4731'},
    'tints the current hair; blonde #c9a26b, brown #5a3825, black #1a1310, ginger #a5522d',
  ],
  [
    'streaks highlights balayage two tone hair accent',
    'hair.color',
    {color: '#6b4327', accent: '#d9a860', streaks: 40},
    'streaks 0..100 % of the locks in the accent color',
  ],
  [
    'ombre dark roots hair root',
    'hair.color',
    {color: '#c08a4e', rootColor: '#3b2417', rootLength: 60, rootFeather: 50},
    'root color, length 0..120 mm and fade 1..80 mm',
  ],
  [
    'stubble five oclock shadow beard shadow unshaven scruff',
    'stubble.set',
    {amount: 45},
    '25 a shadow, 50 stubble, 85 a dense short beard',
  ],
  ['beard facial hair full bearded', 'beard.set', {style: 'full', length: 20}, 'strands; length 1..80 mm'],
  ['gray grey beard old salt pepper', 'beard.set', {gray: 40}, 'share of gray hairs, 0..100'],
  ['clean shaven no beard shave', 'beard.set', {style: 'none'}, 'removes the beard'],
  [
    'nail polish nails nail color manicure painted fingernails varnish',
    'hands.set',
    {polish: '#b3123a'},
    'one color, or five separated by commas from the thumb; none removes it',
  ],
  ['toenails pedicure toe nail polish', 'feet.set', {polish: '#b3123a'}, 'shows on bare feet'],
  [
    'long nails nail length claws fingernail',
    'hands.set',
    {values: {fingerPlateEdge: 6}, kind: 'shape'},
    'nail length, 0..15 mm',
  ],
  [
    'skinny jeans slim pants tight trousers narrow leg',
    'clothing.fit',
    {garment: 'trousers', values: {thighEase: 55, kneeEase: 45, hem: 370, shoe: 8}},
    'slim cut of worn `trousers` (clothing.add trousers first)',
  ],
  [
    'wide leg pants baggy trousers relaxed loose',
    'clothing.fit',
    {garment: 'trousers', values: {thighEase: 145, kneeEase: 140, hem: 485, pleat: 18}},
    'relaxed cut of worn `trousers`',
  ],
  [
    'tuck in shirt tucked',
    'clothing.fit',
    {garment: 'knitCrew', values: {height: 100}},
    'front tuck of a worn top, 0..100',
  ],
  ['naked nude undress no clothes take off all clothing', 'clothing.remove', {garment: 'all'}, 'removes every garment'],
  [
    'hide clothes hide clothing',
    'clothing.visible',
    {garment: 'all', visible: false},
    'hides every garment, keeps the outfit',
  ],
  [
    'change clothes color dye recolor garment colour',
    'clothing.dye',
    {garment: 'hoodie', color: '#3d5a80'},
    'any worn garment; --region for a part of it',
  ],
  [
    'outfit complete look full set of clothes',
    'clothing.look',
    {look: 'heather'},
    'one of heather, plum, washed, bias, tour, midnight',
  ],
  [
    'leather fabric material cloth change',
    'clothing.fit',
    {garment: 'cargo', fabric: 'leather'},
    'fabric of a worn garment',
  ],
  [
    'shoes sneakers trainers footwear',
    'clothing.add',
    {garment: 'canvasLow'},
    'low sneakers; also highTops, boots, buckles, strider',
  ],
  ['hat cap headwear', 'clothing.add', {garment: 'beanie'}, 'ribbed knitted hat'],
  [
    'jewelry jewellery necklace chain',
    'clothing.add',
    {garment: 'pendant'},
    'also crossChain, lockChain, choker, velvetBand',
  ],
  ['shirt top tshirt', 'clothing.add', {garment: 'plainTee'}, 'loose plain T-shirt; also tourTee, longTee, knitCrew'],
  ['pants trousers bottoms jeans', 'clothing.add', {garment: 'cargo'}, 'baggy jeans; `trousers` are plain'],
  ['skin tone complexion skin color tan', 'skin.set', {tone: 7}, '0 light to 15 deep, or #hex'],
  ['dark deep skin tone', 'skin.set', {tone: 12}, '0 light to 15 deep, or #hex'],
  ['pale fair light skin tone', 'skin.set', {tone: 1}, '0 light to 15 deep, or #hex'],
  ['warm light sunset golden evening', 'scene.light', {mood: 'sand', values: {keyWarmth: 40}}, 'keyWarmth -100..100'],
  ['cold blue moon light night', 'scene.light', {mood: 'nocturne', values: {keyWarmth: -40}}, 'keyWarmth -100..100'],
  ['freckles freckled', 'skin.set', {values: {skinFreckles: 60}}, '0..100; or --finish Freckled'],
  [
    'sweat sweaty wet skin after workout',
    'skin.set',
    {values: {skinSweat: 60}},
    '0..100; or --finish "After exercise"',
  ],
  [
    'old wrinkles aged skin lines weathered',
    'skin.set',
    {finish: 'Weathered'},
    'lines and spots; skinLines 0..100 alone',
  ],
  ['shiny dewy glowing skin', 'skin.set', {finish: 'Dewy'}, 'soft shine'],
  ['eye color iris', 'eyes.set', {values: {eyeColor: '#3b6a8a'}}, 'any #hex; eyes.preset 1..12 for ready-made eyes'],
  [
    'lipstick lips lip color',
    'makeup.set',
    {layer: 'Lips', values: {Type: 'Natural', Color: '#9b2f3f', Opacity: 0.7}},
    'Type Natural, Hollywood, Cupid or None',
  ],
  [
    'eyeliner cat eye liner winged',
    'makeup.set',
    {layer: 'Eyes', values: {Type: 'CatEye'}},
    'also ThinLiner, FullThinLiner',
  ],
  [
    'eyeshadow eye shadow smokey smoky eyes makeup',
    'makeup.set',
    {layer: 'Eyes', values: {Type: 'SoftSmokey', PrimaryColor: '#5a3a4a'}},
    'also DramaticSmudge, PandaSmudge',
  ],
  [
    'blush rosy cheeks rouge',
    'makeup.set',
    {layer: 'Blush', values: {Type: 'Apple', Color: '#d9777a', Intensity: 0.5}},
    'also Angled, LowSweep, HighCurve',
  ],
  [
    'foundation concealer',
    'makeup.set',
    {layer: 'Foundation', values: {bApplyFoundation: true, Intensity: 0.5}},
    'PresetIndex 0..34 picks the shade',
  ],
  ['thick bushy eyebrows brows', 'brows.set', {density: 90, lift: 50}, 'density, length, softness, lift 0..100'],
  ['smooth face remove folds bumps younger', 'face.smooth', {amount: 40}, '0..100; 0 removes it'],
  [
    'bigger breasts bust boobs larger chest',
    'body.detail',
    {region: 'breasts', values: {size: 20}},
    'size -30..45 %; body.set chest is the circumference',
  ],
  [
    'bigger butt glutes bum buttocks',
    'body.detail',
    {region: 'glutes', values: {size: 20}},
    'size -30..40 %, projection, lift',
  ],
  ['muscular athletic strong fit buff', 'body.set', {values: {muscularity: 1.2, fat: -0.8}}, '-2..2 and -2.5..2.5'],
  ['fat heavy overweight chubby plump weight', 'body.set', {values: {fat: 1.5}}, '-2.5..2.5'],
  ['thin skinny slim lean body', 'body.set', {values: {fat: -1.5}}, '-2.5..2.5'],
  [
    'man male masculine gender',
    'body.set',
    {values: {'masculine-feminine': -1.5}},
    '-2 masculine, 2 feminine; set it first',
  ],
  [
    'woman female feminine gender',
    'body.set',
    {values: {'masculine-feminine': 1.5}},
    '-2 masculine, 2 feminine; set it first',
  ],
  [
    'wave raise arm lift arm',
    'pose.joint',
    {joint: 'upperarm_r', rotation: [0, -60, 0]},
    'degrees on top of the pose; `exh guide pose` has the axes',
  ],
  ['turn head look sideways', 'pose.joint', {joint: 'head', rotation: [20, 0, 0]}, 'x twists, y leans, z nods'],
  ['look at gaze eye direction', 'face.expression', {gaze: [0.3, 0]}, '[x, y], each -1..1'],
  ['background backdrop color studio', 'scene.backdrop', {color: '#202020'}, 'none for the gradient of the mood'],
  [
    'anime cartoon toon cel shading drawn comic stylized outline',
    'scene.style',
    {style: 'toon'},
    'realistic goes back',
  ],
  ['brighter darker exposure light brightness', 'scene.light', {values: {exposure: 0.4}}, '-2..2 EV'],
  ['transparent background png cutout alpha', 'render', {view: 'front', transparent: true}, 'PNG with alpha, no floor'],
  ['screenshot picture image photo look at see', 'render.sheet', {}, 'five views in one PNG; `render face` for one'],
  ['close up portrait face picture', 'render', {view: 'face'}, 'head from the front'],
  [
    'compare reference photo match picture likeness',
    'render.compare',
    {reference: 'reference.png', view: 'front'},
    'side by side, with the width of both outlines',
  ],
  [
    'compare face with portrait photo likeness resemblance person',
    'face.compare',
    {pictures: ['face.png']},
    'side by side from the same camera, mm per feature',
  ],
  [
    'unreal engine ue5 game export',
    'export',
    {format: 'game', bones: 'ue5', lod: [1, 0.5, 0.25]},
    'engine-ready GLB with levels of detail',
  ],
  [
    'unity mixamo game export',
    'export',
    {format: 'game', bones: 'mixamo', lod: [1, 0.5, 0.25]},
    'engine-ready GLB with levels of detail',
  ],
  [
    'godot game export',
    'export',
    {format: 'game', bones: 'godot', lod: [1, 0.5, 0.25]},
    'engine-ready GLB with levels of detail',
  ],
  ['taller tall person bigger height', 'body.set', {values: {height: 182}}, 'body height, cm'],
  ['short shorter small person height', 'body.set', {values: {height: 158}}, 'body height, cm'],
  ['close closed shut eyes asleep blink', 'face.expression', {values: {blink: 1}}, '0 open, 1 closed'],
  [
    'export glb gltf model download 3d file rigged',
    'export',
    {format: 'glb', out: 'character.glb'},
    'rigged GLB in the current pose',
  ],
  ['save project file keep', 'session.save', {path: 'character.exhuman'}, 'reopen with session.open --path'],
  ['start new character create begin', 'session.open', {name: 'hero', preset: 'neutral'}, 'asian (dressed) or neutral'],
  ['go back revert mistake', 'undo', {}, 'one step; snapshot.restore for a named state'],
]

/** Words that mean a word of ours. A query word also counts as each of these, for a little less. */
const SYNONYMS: Readonly<Record<string, string>> = {
  jacket: 'coat biker',
  coat: 'jacket',
  blazer: 'jacket',
  jeans: 'denim',
  pants: 'trousers',
  slacks: 'trousers',
  pullover: 'sweater',
  jumper: 'sweater',
  tshirt: 'tee shirt',
  tee: 'shirt',
  shirt: 'tee',
  stockings: 'tights',
  pantyhose: 'tights',
  leggings: 'capri',
  trainers: 'sneakers',
  shoe: 'shoes sneakers boots',
  spectacles: 'glasses',
  sunglasses: 'glasses',
  eyewear: 'glasses',
  cap: 'beanie',
  hat: 'beanie',
  necklace: 'pendant chain',
  jewelry: 'pendant',
  bracelet: 'cuff',
  ring: 'band',
  singlet: 'tank',
  gown: 'dress',
  shorts: 'cutoff',
  hairclip: 'clip',
  barrette: 'clip',
  scarf: 'choker',
  bangs: 'fringe',
  ponytail: 'tail',
  pigtail: 'tail',
  plait: 'braid',
  curls: 'coils curl',
  curly: 'curl coils',
  wavy: 'waves',
  afro: 'coils',
  haircut: 'hair',
  hairstyle: 'hair',
  moustache: 'mustache',
  sideburns: 'muttonchops',
  butt: 'glutes',
  bum: 'glutes',
  ass: 'glutes',
  boobs: 'breasts',
  bust: 'breasts chest',
  bosom: 'breasts',
  belly: 'waist fat',
  stomach: 'waist',
  tummy: 'waist',
  torso: 'waist',
  legs: 'leg inseam',
  leg: 'inseam',
  arms: 'arm',
  arm: 'bicep',
  biceps: 'bicep',
  shoulders: 'shoulder',
  hips: 'hip',
  tall: 'height',
  size: 'height',
  weight: 'fat',
  muscles: 'muscularity',
  muscle: 'muscularity',
  feet: 'foot',
  nostril: 'nostrils',
  eyebrows: 'brows brow',
  eyebrow: 'brow brows',
  eyelashes: 'lashes',
  eyelash: 'lashes',
  taller: 'height',
  fatter: 'fat',
  slimmer: 'fat',
  stronger: 'muscularity',
  cheekbones: 'cheekbone',
  cheeks: 'cheek',
  lip: 'lips',
  jawline: 'jaw',
  ears: 'ear',
  eyes: 'eye',
  mole: 'spots',
  acne: 'spots',
  wrinkles: 'lines',
  smiling: 'smile',
  grin: 'smile',
  happy: 'smile laugh',
  sad: 'concern frown',
  angry: 'furrow',
  surprised: 'surprise',
  shocked: 'surprise',
  winking: 'blink',
  wink: 'blink',
  closed: 'blink',
  open: 'open',
  tpose: 't',
  apose: 'a',
  walking: 'stride',
  walk: 'stride',
  crouch: 'squat',
  standing: 'relaxed study',
  stand: 'relaxed',
  ballerina: 'ballet',
  heels: 'tiptoe',
  heel: 'tiptoe',
  clench: 'fist',
  pointing: 'point',
  colour: 'color',
  grey: 'gray',
  lighting: 'light',
  lights: 'light',
  sunny: 'daylight',
  dark: 'nocturne graphite',
  night: 'nocturne',
  picture: 'render',
  screenshot: 'render',
  image: 'render',
  photo: 'render',
  turnaround: 'sheet',
  bigger: 'size',
  larger: 'size',
  smaller: 'size',
  wider: 'width',
  wide: 'width',
  narrower: 'width',
  narrow: 'width',
  longer: 'length',
  long: 'length',
  shorter: 'length',
  fuller: 'fullness',
  full: 'fullness',
  higher: 'height',
  lower: 'height',
  thicker: 'thickness',
  thinner: 'thickness fullness',
  measurements: 'measure',
  dimensions: 'measure',
  csv: 'measure',
  gltf: 'glb',
  fbx: 'glb',
  unreal: 'ue5',
  animation: 'animation',
  animate: 'animation play',
  history: 'history',
  delete: 'remove',
  wear: 'add',
  load: 'open',
  reload: 'open',
  revert: 'undo',
}

const MORE = new Set(
  'bigger larger wider longer higher fuller thicker broader more rounder deeper big large wide long high full thick broad'.split(
    ' ',
  ),
)
const LESS = new Set(
  'smaller narrower shorter lower thinner less flatter weaker small narrow short low thin slim flat tiny slender'.split(
    ' ',
  ),
)
const NOISE = new Set(
  'a an the of to for in on with and or my her his their its make give set change want get how do i me it is be some please character color colour'.split(
    ' ',
  ),
)

const wordsOf = (text: string): string[] =>
  text
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/t[\s-]shirt/g, 'tshirt')
    .replace(/\b([ta])[\s-]pose/g, '$1pose')
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter(word => word !== '')

const stem = (word: string) => (word.length > 3 ? word.replace(/(?<!s)s$/, '') : word)
/** Each word as written and without its plural. */
const stems = (text: string): ReadonlySet<string> => new Set(wordsOf(text).flatMap(word => [word, stem(word)]))

/** A value that shows: a third of the way up or down from the middle, on round numbers. */
function step({min = 0, max = 100}: Control, direction: 1 | -1): number {
  const middle = min < 0 && max > 0 ? 0 : (min + max) / 2
  const value = middle + (direction > 0 ? max - middle : middle - min) * 0.35 * direction
  const digits = max - min <= 5 ? 1 : 0
  return Number(value.toFixed(digits))
}

/** The middle of what the body can do is far from the middle of people. */
function bodyStep(command: string, control: Control, direction: 1 | -1): number {
  const usual = command === 'body.set' ? BODY_CONTROLS.find(body => body.key === control.key)?.usual : undefined
  return usual ? usual[direction > 0 ? 1 : 0] : step(control, direction)
}

const controlEntries = (): Entry[] =>
  CONTROL_TABLES.flatMap(table => {
    const [command = '', part] = table.split(' ')
    const def = commandNamed(command)
    if (!def || command === 'clothing.fit') return []
    const extra: Input = part === 'shape' ? {kind: 'shape'} : part ? {region: part} : {}
    return controlTable(table).map((control): Entry => {
      const value = (at: 1 | -1): Input => ({
        ...extra,
        values: {[control.key]: control.group === 'color' ? '#8a5a44' : bodyStep(command, control, at)},
      })
      const unit = BODY_CONTROLS.find(body => command === 'body.set' && body.key === control.key)?.unit
      return {
        command,
        input: value(1),
        // An expression has no size: "bigger eyes" is not a wide-eyed look.
        ...(command === 'face.expression' ? {} : {more: value(1), less: value(-1)}),
        about: `${control.label}${range(control) ? `, ${unit ? 'about ' : ''}${range(control)}${unit ? ` ${unit}` : ''}` : ''}`,
        name: stems(`${control.key} ${control.label}`),
        text: stems(`${control.group} ${part ?? ''} ${def.group}`),
        // The sliders most faces need come before the 180 anatomy rows and the hand and foot shapes.
        weight: command === 'body.set' ? 1 : control.group.endsWith(' anatomy') || part === 'shape' ? -0.9 : 0,
      }
    })
  })

const KIND_NAMES: Readonly<Record<string, string>> = {
  handPresets: 'hand pose',
  footPresets: 'foot pose',
  expressions: 'expression',
  poses: 'body pose',
  beards: 'beard style',
  lights: 'light mood',
  lashes: 'eyelashes',
  hairstyles: 'hairstyle',
  looks: 'complete outfit',
  finishes: 'skin finish',
  views: 'camera view',
  presets: 'starting body',
  clips: 'animation clip',
}

const choiceEntries = (): Entry[] =>
  CHOICE_FIELDS.flatMap(field => {
    const [command = '', key = ''] = field.split(' ')
    const kind = choiceKind(command, key)
    const def = commandNamed(command)
    if (!kind || !def || ['tones', 'joints'].includes(kind) || /^(session\.reset|render\.|run)/.test(command)) return []
    return choices(kind).map(({id, name, about}): Entry => ({
      command,
      id,
      input: {...(command === 'clothing.fit' ? {garment: 'hoodie'} : {}), [key]: kind === 'eyes' ? Number(id) : id},
      about: [name === id ? '' : name, KIND_NAMES[kind], about].filter(Boolean).join(', '),
      name: stems(`${id} ${name}`),
      text: stems(`${about} ${KIND_NAMES[kind] ?? kind} ${def.group}`),
      weight: kind === 'fabrics' ? -0.6 : 0.2,
    }))
  })

/** The input of an example, so that a hit on the command itself runs as it is: the first, or one with `key`. */
function sampleInput(def: CliCommand, key?: string): Input {
  const inputs = def.examples.map((example): Input => {
    if (example.input) return example.input
    const args = example.cli.match(/'[^']*'|"[^"]*"|\S+/g) ?? []
    const {rest} = splitGlobals(args.map(word => word.replace(/^(['"])(.*)\1$/, '$2')))
    return parseCommandArgs(def, rest.slice(1))
  })
  return (key === undefined ? undefined : inputs.find(input => key in input)) ?? inputs[0] ?? {}
}

const commandEntries = (): Entry[] =>
  commands.map(def => ({
    command: def.name,
    input: sampleInput(def),
    about: def.summary,
    sample: true,
    // `hair` alone means hair.set.
    ...(def.name.endsWith('.set') ? {id: def.group} : {}),
    name: stems(def.name),
    text: stems(`${def.summary} ${def.fields.map(field => field.key).join(' ')}`),
    weight: 0.1,
  }))

const optionEntries = (): Entry[] =>
  commands.flatMap(def =>
    def.fields
      .filter(
        field =>
          field.description &&
          !def.positional.includes(field.key) &&
          field.key !== def.assignments &&
          field.key !== 'out',
      )
      .map(field => ({
        command: def.name,
        input: sampleInput(def, field.key),
        sample: true,
        about: `--${field.key.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}: ${field.description}`,
        name: stems(`${field.key} ${(field.values ?? []).join(' ')}`),
        text: stems(`${field.description} ${def.name}`),
        weight: -0.4,
      })),
  )

let index: ReadonlyArray<Entry> | undefined
const entries = (): ReadonlyArray<Entry> =>
  (index ??= [
    ...RECIPES.flatMap(([words, command, input, about]) =>
      commandNamed(command) ? [{command, input, about, name: stems(words), text: stems(about), weight: 0.5}] : [],
    ),
    ...choiceEntries(),
    ...controlEntries(),
    ...commandEntries(),
    ...optionEntries(),
  ])

export const recipes = (): ReadonlyArray<Hit> => RECIPES.map(([, command, input, about]) => ({command, input, about}))

/** How well one query word matches an entry: its name counts most, then its description. */
function match(entry: Entry, word: string): number {
  if (entry.name.has(word)) return 3
  if (entry.text.has(word)) return 1.2
  if (word.length > 3)
    for (const own of entry.name) if (own.startsWith(word) || (own.length > 3 && word.startsWith(own))) return 1.6
  return 0
}

/** How many entries know a word: "hair" says less than "ponytail". */
const rarity = (word: string, all: ReadonlyArray<Entry>) => {
  const known = all.reduce((n, entry) => n + (entry.name.has(word) || entry.text.has(word) ? 1 : 0), 0)
  return known === 0 ? 1 : Math.max(0.4, 1.6 - Math.log10(known + 1) * 0.55)
}

/** The one word an entry is about: the id of a choice or the key of a control. */
const ownKey = ({input, more, id}: Entry) => id ?? (more && Object.keys((input.values as object | undefined) ?? {})[0])

/** The call with the color that was asked for, where it takes one. */
function colored(command: string, input: Input, name: string): Input {
  const hex = colorNamed(name, command)
  const def = commandNamed(command)
  if (!hex || !def || input.style === 'none') return input
  const values = input.values as Record<string, unknown> | undefined
  const key = Object.keys(values ?? {}).find(own => /color$/i.test(own))
  if (key) return {...input, values: {...values, [key]: hex}}
  if ('polish' in input) return {...input, polish: hex}
  return def.fields.some(field => field.key === 'color' && field.color) &&
    /^(clothing\.(add|dye)|hair\.|beard|brows|scene)/.test(command)
    ? {...input, color: hex}
    : input
}

export function search(query: string, limit = 10): Hit[] {
  const all = entries()
  const words = wordsOf(query).filter(word => !NOISE.has(word))
  const color = words.find(isColorName)
  // The color goes into the call; it finds nothing of its own unless it is all there is.
  const asked = words.filter(word => word !== color)
  if (!asked.length) asked.push(...words)
  if (!asked.length) return []
  const direction = asked.some(word => MORE.has(word)) ? 1 : asked.some(word => LESS.has(word)) ? -1 : 0
  const removing = words.some(word => ['remove', 'without', 'off', 'delete'].includes(word))
  const terms = asked.map(word => {
    const own = stem(word)
    return {
      word,
      own,
      other: (SYNONYMS[word] ?? SYNONYMS[own] ?? '').split(' ').filter(Boolean).map(stem),
      // "wider" says which way to go, "hips" says what: the direction alone finds nothing.
      size: MORE.has(word) || LESS.has(word),
      weight: rarity(own, all),
    }
  })
  const scored = all.flatMap(entry => {
    let score = 0,
      found = 0,
      things = 0
    for (const {word, own, other, size, weight} of terms) {
      const best = Math.max(
        match(entry, word),
        0.9 * match(entry, own),
        ...other.map(meant => 0.8 * match(entry, meant)),
      )
      score += best * weight * (size ? 0.5 : 1)
      if (best > 0) {
        found++
        if (!size) things++
      }
    }
    if (things === 0 && terms.some(term => !term.size)) return []
    if (found === 0) return []
    // An entry that answers every word beats one that repeats a single one.
    const share = found / terms.length
    const input =
      direction > 0 ? (entry.more ?? entry.input) : direction < 0 ? (entry.less ?? entry.input) : entry.input
    // "hip" is what was asked for; "high hip" is near it.
    const whole = terms.some(({word, own}) => [word, own].includes(ownKey(entry) ?? '')) ? 0.8 : 0
    const total = score * (0.4 + 0.6 * share) + whole + entry.weight + (direction !== 0 && entry.more ? 0.7 : 0)
    if (total < 1) return []
    if (removing && entry.command === 'clothing.add')
      return [
        {hit: {command: 'clothing.remove', input: {garment: input.garment}, about: entry.about}, total: total + 2},
      ]
    const painted = color ? colored(entry.command, input, color) : input
    return [
      {
        hit: {command: entry.command, input: painted, about: entry.about},
        total: total + (painted === input || entry.sample ? 0 : 1.5),
      },
    ]
  })
  const seen = new Set<string>()
  const best = scored.sort((a, b) => b.total - a.total)
  const floor = (best[0]?.total ?? 0) * 0.45
  return best
    .filter(({hit, total}) => {
      const key = JSON.stringify([hit.command, hit.input])
      if (total < floor || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, limit)
    .map(({hit}) => hit)
}

const short = (text: string) => (text.length > 96 ? text.slice(0, 93).replace(/\s+\S*$/, '') + ' ...' : text)

export const hitCall = (hit: Hit, surface: Surface = 'cli') => callText(surface, commandNamed(hit.command)!, hit.input)

export function searchText(query: string, surface: Surface = 'cli'): string {
  const hits = search(query)
  if (!hits.length)
    return `Nothing found for "${query}". Try one plain word (jacket, nose, light), or ${surface === 'mcp' ? 'exh_guide {"topic":"list"}' : 'exh guide --list'}.`
  return hits.map(hit => `${hitCall(hit, surface)}${hit.about.trim() ? `  # ${short(hit.about)}` : ''}`).join('\n')
}
