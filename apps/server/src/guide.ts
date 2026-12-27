// The guide in tiers: `exh guide` is one screen, `exh guide <topic>` is what a script needs about one
// part, with the ids and ranges of the catalog and the options of the manifest. Lines about a command
// that this build does not have are left out (`has`, `takes`), so the text never names one that is missing.
import type {CliCommand} from '@exhuman/contracts'
import {callText, type Surface} from './call.ts'
import {BODY_CONTROLS, choices, choiceIds, controlTable, type Choice} from './catalog.ts'
import {commandLines, controlList, describeText, range} from './help.ts'
import {commandNamed, resolveCommand} from './manifest.ts'
import {searchText} from './search.ts'

const has = (command: string) => commandNamed(command) !== undefined
const fieldOf = (command: string, key: string) => commandNamed(command)?.fields.find(f => f.key === key)
const takes = (command: string, key: string) => fieldOf(command, key) !== undefined
/** Lines that are only there when what they are about is. */
const when = (condition: boolean, ...lines: string[]) => (condition ? lines : [])

const ids = (kind: string) => choiceIds(kind).join(', ')
const values = (command: string, key: string) => (fieldOf(command, key)?.values ?? []).join(', ')
const between = (command: string, key: string) => range(fieldOf(command, key) ?? {})
const keyRange = (table: string, key: string) => range(controlTable(table).find(c => c.key === key) ?? {})
const fit = (key: string) => keyRange('clothing.fit', key)

/** `Nose: bridge, noseWidth` for every group of a table. */
const groups = (table: string, skip: (group: string) => boolean) =>
  [...new Set(controlTable(table).map(c => c.group))]
    .filter(group => !skip(group))
    .map(group => {
      const own = controlTable(table).filter(c => c.group === group)
      return `${group}: ${own.map(c => c.key).join(', ')}`
    })

/** A garment in a few words: the first part of its note. */
const inShort = (about: string) => about.split(/[,;]/)[0]!.replace(/^(?:black|full-length) (?=\w+ \w)/, '')

const SORTED = {
  Everyday:
    'jeans slimJeans looseJeans chinos taperedChinos crewTee scoopTank ribSweater plainHoodie buttonShirt openShirt leatherJacket pleatedMidi flareDress satinSlip opaqueTights lowSneakers laceShoes loafers ankleBoots combatBoots',
  Tops: 'sandTop sweater motoJacket knitCrew checkShirt hoodie longTee meshTop tourTee plainTee laceTie halterTop',
  Bottoms: 'sandShorts pleats tights trousers plaidMini plaidInk cutoff cargo capri',
  Dresses: 'slipDress plaidDress',
  Shoes: 'boots buckles strider highTops canvasLow',
}
const garmentLines = () => {
  const known = Object.values(SORTED).flatMap(list => list.split(' '))
  const line = (title: string, list: ReadonlyArray<Choice>, notes: boolean) =>
    `${title}: ${list.map(({id, about}) => (notes ? `${id} (${inShort(about)})` : id)).join(', ')}`
  return [
    ...Object.entries(SORTED).map(([title, list]) =>
      line(
        title,
        choices('garments').filter(({id}) => list.split(' ').includes(id)),
        // Their names say what they are.
        title !== 'Everyday',
      ),
    ),
    // Everything else, so that a new garment is listed before someone sorts it.
    line(
      'Other',
      choices('garments').filter(({id}) => !known.includes(id)),
      false,
    ),
  ]
}

const RUN_FLAGS = ['views', 'out', 'save', 'glb', 'qa'].filter(flag => takes('run', flag))
const scripts = has('character') && takes('run', 'script')

const start = () => [
  '# exhuman: 3D human characters from the command line',
  '',
  ...(scripts
    ? [
        'Write the character as a script, run it, look at the picture, change the script, run it again.',
        '',
        '```js',
        '// character.js',
        'character({',
        "  preset: 'neutral',",
        '  body: {masculineFeminine: 1.5, height: 172, waist: 68, hip: 98},',
        '  face: {noseWidth: -20, jawWidth: -15, eyeSize: 10},',
        '  skin: {tone: 6},',
        "  hair: {style: 'tousled', color: '#3b2417'},",
        "  outfit: [{garment: 'ribSweater', color: '#7c8f86'}, 'jeans', 'lowSneakers'],",
        "  pose: 'contrapposto',",
        '})',
        '```',
        '```sh',
        ...when(!takes('run', 'preset'), 'exh --session hero session.open --preset neutral'),
        `exh --session hero run character.js${takes('run', 'views') ? ' --views front,three-quarter,face' : ''}${takes('run', 'qa') ? ' --qa' : ''}`,
        ...when(
          takes('run', 'save') && takes('run', 'glb'),
          'exh --session hero run character.js --save hero.exhuman --glb hero.glb   # when it looks right',
        ),
        '```',
      ]
    : [
        'Write the character as steps, run them, look at the picture, change the steps, run them again.',
        '',
        '```sh',
        'exh --session hero session.open --preset neutral',
        "cat > steps.json <<'E'",
        '[{"command":"body.set","input":{"masculine-feminine":1.5,"height":172,"waist":68}},',
        ' {"command":"hair.set","input":{"style":"lob","color":"#3b2417"}},',
        ' {"command":"clothing.look","input":{"look":"washed"}}]',
        'E',
        'exh --session hero run steps.json',
        'exh --session hero render.sheet --views front,three-quarter,face',
        'exh --session hero session.save hero.exhuman',
        'exh --session hero export glb --out hero.glb',
        '```',
      ]),
  ...when(scripts, 'Only what differs is edited. Left out: stays. null: back to the default. outfit: the whole list.'),
  'A run is one undo step, and a mistake changes nothing.',
  'Open the PNG and judge it: numbers do not show whether a character looks right.',
  '',
  'Lengths are cm, colors #RRGGBB, most sliders -100..100. --session names the character.',
  'Missing character files: ask the person to run `exh setup`. Only they can accept its terms.',
  '',
  'exh search leather jacket   the call for plain words',
  'exh guide body,face,hair    the ids and ranges of these parts, in one answer',
  'exh describe <command>      its options; without a name, every command',
  '',
  `Topics: ${topicNames().join(', ')}`,
]

const TOPICS: Readonly<Record<string, {about: string; text: () => ReadonlyArray<string>}>> = {
  script: {
    about: 'how a run works: scripts, steps, what comes back',
    text: () => [
      ...when(
        scripts,
        'A script is JavaScript in which every command is a function that takes its options:',
        "  exh clothing.add hoodie --color '#3d5a80'   is  clothing.add({garment: 'hoodie', color: '#3d5a80'})",
        '  exh body.set waist=66                       is  body.set({waist: 66})',
        'Commands run in order. Await one to use its answer: const m = await body.measure({survey: false})',
        'A script has no network, files or timers.',
        ...when(
          takes('run', 'args'),
          `--args '{"waist":70}' is \`args\` in the script; log(...) adds lines to the answer.`,
        ),
        ...when(
          takes('run', 'fresh'),
          '--fresh starts over from the preset, so the script alone decides the character.',
        ),
        '',
      ),
      'Steps are the same as JSON, for `exh run steps.json` or `exh run -` (stdin):',
      '  [{"command":"hair.set","input":{"style":"lob"}},{"command":"pose.set","input":{"pose":"stride"}}]',
      '',
      'A run is one undo step. The first mistake stops it and puts the character back as it was.',
      'Not inside a run: session, snapshot and history commands, and run itself.',
      ...when(RUN_FLAGS.length > 0, `Options: ${RUN_FLAGS.map(flag => `--${flag}`).join(', ')}. See exh describe run.`),
      ...when(!takes('run', 'views'), 'Then look: exh render.sheet --views front,three-quarter,face'),
      '',
      'Order: body, face and skin, hair, clothing, pose, scene. Clothes and hair follow later changes of the body.',
      'Say what you want, not how much to change it: then the script can run again and again.',
      'Ids and ranges: exh guide body, face, hair, clothing, pose, scene.',
    ],
  },
  character: {
    about: 'the parts of a character and where each is set',
    text: () => [
      ...when(
        has('character'),
        '`character({...})` in a script declares the wanted character; running it again changes nothing.',
        '  Its parts: exh describe character.',
        '',
      ),
      ...when(has('character.get'), 'exh character.get prints the present one in the same form.', ''),
      `Start: exh session.open --preset <id>`,
      ...choices('presets').map(({id, name, about}) => `  ${id}: ${name}, ${about}`),
      '',
      'Part      Set with                                           Read with',
      'body      body.set, body.detail                              body.params, body.measure',
      'face      face.set, face.smooth, face.expression             face.params shape',
      'look      skin.set, eyes.set, eyes.preset, lips.set,         look.params skin, eyes, lips or makeup',
      '          makeup.set',
      'hair      hair.set, hair.color, hair.groom, beard.set,       hair.params',
      '          stubble.set, brows.set, lashes.set',
      'clothing  clothing.look, clothing.add, clothing.dye,         clothing.list',
      '          clothing.fit, clothing.remove',
      'pose      pose.set, pose.joint, hands.set, feet.set          pose.params',
      'scene     scene.light, scene.backdrop, scene.style           scene.params',
      '',
      'state.get <path> reads anything else. state.set <path> <json> writes it, and nothing checks the value.',
      '',
      'Plausible adults, cm:',
      "  body.set({'masculine-feminine': 1.5, height: 168, chest: 90, waist: 70, hip: 97})",
      "  body.set({'masculine-feminine': -1.5, muscularity: 0.5, height: 180, chest: 102, waist: 84, hip: 99})",
    ],
  },
  body: {
    about: 'measurements, build, breasts and glutes',
    text: () => [
      "body.set({'masculine-feminine': 1.5, height: 172, waist: 68, hip: 98})",
      "body.set({waist: 64, pin: ['height', 'hip']})   // pin: these keep their present value",
      '',
      `Build, no unit: ${controlList(BODY_CONTROLS.filter(c => !c.unit))}`,
      '  masculine-feminine: -2 masculine, 2 feminine. Set it before the measurements, or with them.',
      'Circumferences and lengths, about what a body takes, cm:',
      `  ${controlList(BODY_CONTROLS.filter(c => c.unit))}`,
      'The limits move with the height; body.params has the live ones, and an error names them.',
      'Everything is in cm: a height of 1.78 m is 178.',
      '',
      'exh character.vary 17                  another person from this one: 17 always gives the same body and face',
      '  --strength 0..1, --keep height,waist, --scope body or face. For a crowd: one session or snapshot per number.',
      '',
      'A value you set is pinned, and the solver moves the others to fit. `missed` in the answer lists what the',
      "body could not reach: unpin something with body.pin({keys: ['hip'], off: true}) or body.unpin-all.",
      '',
      "body.detail({region: 'breasts', size: 20, lift: 10})   // side: 'left' or 'right' for one",
      `  breasts: ${controlList(controlTable('body.detail breasts'))}`,
      `  glutes: ${controlList(controlTable('body.detail glutes'))}`,
      '',
      'body.measure lists what was reached. Judge the picture from the front and from the left.',
    ],
  },
  face: {
    about: 'face shape, expression, skin, eyes, lips, makeup',
    text: () => [
      'face.set({noseLength: -15, jawWidth: -25, eyeSize: 10})   // -100..100: 15 shows, 60 is a lot',
      ...groups('face.set', group => group.endsWith(' anatomy')).map(line => `  ${line}`),
      `  and ${controlTable('face.set').filter(c => c.group.endsWith(' anatomy')).length} finer rows, some past 100 (face.params has each range): exh search upper lid`,
      '  lidCover 100 monolid, 150 hooded, -100 deep crease; lidDroop lowers the outer half; cornerFold inner fold',
      'face.smooth({amount: 40})   // 0..100, folds and bumps',
      `face.expression({preset: 'smile'})   // ${ids('expressions')}`,
      '  or channels 0..1: browRaise, blink, squint, smile, frown, purse, jawOpen; gaze: [x, y], -1..1',
      '',
      "skin.set({color: '#8f5d4c'})   // as seen in a picture: sample a matte, lit cheek; compare in daylight",
      '  fine-tune 0..100: skinUndertone (sheen, lids), skinVariation (with skinFreckles: freckles all over), skinPores',
      "skin.photo({picture: 'face.png'})   // freckles, moles, blush; match does it too",
      "face.age({years: 60})   // 18..90, over your own values; values: {lines, texture, tone, shape} in %; years: 'none'",
      '  Hair stays: grey it with hair.color, brows.set and stubble.set.',
      `skin.set({tone: 6, finish: 'Dewy', skinFreckles: 40})   // tone ${between('skin.set', 'tone')}, light to deep, or #hex`,
      `  finish: ${ids('finishes')}`,
      '  marks: [{x: -41, y: -31, size: 1.9, depth: 48}]   // moles, mm; x+ her left; pupils y 5, nose tip -28, chin -95',
      '  0..100: skinFreckles, skinOil, skinSweat, skinLines, skinSpots, skinFlush',
      `eyes.preset({index: 4})   // 1..${choices('eyes').length}; or eyes.set({eyeColor: '#5b87a8', eyePupil: 35})`,
      "lips.set({lipColor: '#a0675f', lipGloss: 20, lipPale: 60})   // the bare lips; lipPale takes out the pink",
      "makeup.set({layer: 'Lips', values: {Type: 'Natural', Color: '#9b2f3f', Opacity: 0.6}})",
      `  Type for Lips: ${ids('makeupLips')}; Blush: ${ids('makeupBlush')}`,
      `  Eyes: ${ids('makeupEyes')}`,
      '  Eyes take PrimaryColor and SecondaryColor. Opacity, Intensity, Roughness 0..1.',
    ],
  },
  hair: {
    about: 'cuts, color, groom, beard, stubble, brows, lashes',
    text: () => [
      "hair.set({style: 'tousled', color: '#3b2417'})   // 'none' removes it",
      '  Most natural, a root for every hair: tousled, softBob, long, swept, sidePart, curlyCrop, coily. All:',
      `  ${choices('hairstyles')
        .map(({id, name, about}) => (about || name.toLowerCase() !== id ? `${id} (${about || name})` : id))
        .join(', ')}`,
      "hair.color({color: '#6b4327', accent: '#d9a860', streaks: 40})   // rootColor, rootLength 0..120 mm",
      '  blonde #c9a26b, brown #5a3825, black #1a1310, ginger #a5522d',
      "hair.groom({length: 120, volume: 20})   // zone: 'fringe', 'sides' or 'back' for one part",
      `  ${controlList(controlTable('hair.groom'))}`,
      '  hair.groom({part: 55, bangs: 60})   // part + is her left; bangs, fade, tuckLeft, tuckRight, gray 0..100',
      '  fade: skin at the ears and nape. waveSize: mm of one wave, curl its height.',
      '  fadeHeight 75: a high fade. lineUp 80: a square hairline. flyaway: loose hairs. tuckLeft 90: her left ear shows.',
      '  From a photo: exh hair.match face.png fits cut, groom and color. crown: height on top.',
      '  a zone takes length, curl, part, volume, hold',
      '',
      `beard.set({style: 'full', length: 20})   // ${ids('beards')}, none`,
      `  length ${between('beard.set', 'length')} mm, mustacheLength ${between('beard.set', 'mustacheLength')} mm, density, curl, gray 0..100`,
      `  short at length 10, density 85: a dense, dark beard. edge 80: a clean line. areas 0..100: ${controlTable(
        'beard.set',
      )
        .map(c => c.key)
        .join(', ')}`,
      'stubble.set({amount: 45})   // 25 a shadow, 50 stubble; scalp: 70 shades the skin of a buzz cut',
      "brows.set({color: '#2a1d18', density: 80})   // density, thickness, arch, length, softness, lift 0..100",
      '  thickness 90, arch 10: heavy, straight brows. 50 and 50 are normal.',
      `lashes.set({shape: 'LongCurl'})   // ${ids('lashes')}`,
      '',
      'Look at hair from the front, the left and the back.',
    ],
  },
  clothing: {
    about: 'garments, outfits, color, fit, fabric',
    text: () => [
      "clothing.add({garment: 'hoodie', color: '#3d5a80'})   // hides what it replaces",
      ...garmentLines(),
      `clothing.look({look: 'plum'})   // a whole outfit: ${ids('looks')}`,
      "clothing.dye({garment: 'hoodie', color: '#222222'})   // region: see clothing.list. Thread, buttons, soles stay",
      "clothing.remove({garment: 'all'})   // or one id",
      "clothing.visible({garment: 'hoodie', visible: false})",
      "clothing.fit({garment: 'knitCrew', height: 100})   // front tuck",
      `  most: ease ${fit('ease')}, length ${fit('length')} %, offset ${fit('offset')}`,
      `  trousers, mm: thighEase ${fit('thighEase')}, kneeEase ${fit('kneeEase')}, hem ${fit('hem')}, shoe ${fit('shoe')}, pleat ${fit('pleat')}`,
      '  everyday tops and dress, mm: chestEase, waistEase, neckDrop, sleeveEase; buttonShirt tucked=false',
      '  openShirt check 40..250 % (plaid size); motoJacket belted=false. Slim legs go into boots',
      `  fabric: ${ids('fabrics')}`,
      ...when(has('clothing.settle'), 'clothing.settle()   // loose clothes fall and fold. Last, after body and pose'),
    ],
  },
  pose: {
    about: 'poses, joints, hands, feet, nails',
    text: () => [
      `pose.set({pose: 'contrapposto', amount: 80})   // amount 0..100 %`,
      `  ${ids('poses')}`,
      '',
      "pose.joint({joint: 'head', rotation: [15, 0, 0]})   // degrees on top of the pose; replaces the last value",
      '  joints: head, neck_01, spine_04 (chest), spine_02, pelvis; with _l or _r: clavicle, upperarm, lowerarm,',
      '  hand, thigh, calf, foot, ball. mirror: true turns the other side too.',
      '  x twists the bone.',
      '  y+ brings an arm or a leg toward the middle, y- lifts it out; head, neck and spine lean to their left.',
      '  z- brings an arm forward and bends an elbow or a knee; z+ moves a thigh forward, the head and spine back.',
      '  A guard, both fists up:',
      "  pose.joint({joint: 'upperarm_l', rotation: [0, 10, -40], mirror: true})",
      "  pose.joint({joint: 'lowerarm_l', rotation: [0, -5, -115], mirror: true})",
      '  pose.clear removes the turns.',
      '',
      `hands.set({preset: 'fist', side: 'right'})   // ${ids('handPresets')}`,
      `  ${controlList(controlTable('hands.set').filter(c => ['Gesture', 'Wrist'].includes(c.group)))}`,
      `feet.set({preset: 'tiptoe'})   // ${ids('footPresets')}`,
      "hands.set({polish: '#b3123a'})   // nails: one color, or five separated by commas from the thumb",
      "hands.set({kind: 'shape', values: {fingerPlateEdge: 6}})   // nail length, 0..15 mm",
      '',
      `animation.play({clip: 'Idle', time: 1.5})   // one frame of ${ids('clips')}; animation.stop ends it`,
    ],
  },
  animation: {
    about: 'clips: look at one, make one, export it',
    text: () => [
      `Clips: ${ids('clips')}`,
      'exh render.frames walk left --count 6      a clip in one picture',
      `exh animation.make bow --keys '[{"time":0,"pose":"relaxed"},{"time":0.8,"joints":{"spine_02":[0,0,-25]}},{"time":2,"pose":"relaxed"}]'`,
      '  The first key is at 0. A key lists only what changes; one with just a time holds.',
      '  pose restarts the body. joints turn as in pose.joint; hands, expression and gaze work too.',
      '  Feet stay put while move [x,y,z] cm shifts the hips. lift: left, right or both frees a foot; heel rolls it.',
      '  --loop: the last frame leads into the first. A looped walk stays on the spot, and speed says how fast to move it.',
      '  Look from the front and the left, change the keys, run it again: the same name replaces the clip.',
      '  Raise an arm to wave: upperarm_r [-72,-38,-14], lowerarm_r [0,0,-108].',
      'exh animation.import dance.fbx                       a clip from Mixamo or another program (.fbx, .glb)',
      'exh pose.from-clip dance --time 1.2                  one moment of a clip as the pose',
      'exh export game --clips Idle,walk --out hero.glb     for engines',
      'exh export animation --clip wave --out wave.glb      the full face rig, a large file',
      'Clothes follow the bones; a skirt does not swing.',
      '',
      "face.expression({lookAt: 'camera'})   // the eyes, after the pose",
    ],
  },
  scene: {
    about: 'light, backdrop and toon style',
    text: () => [
      "scene.light({mood: 'daylight', exposure: 0.3})",
      `  mood: ${choices('lights')
        .map(({id, name}) => (name.toLowerCase() === id ? id : `${id} (${name})`))
        .join(', ')}`,
      ...controlTable('scene.light').map(c => `  ${c.key.padEnd(14)}${range(c)} ${c.group}, ${c.label.toLowerCase()}`),
      '  floor         true or false, the shadow on the ground',
      "scene.backdrop({color: '#202020'})   // 'none' for the gradient of the mood",
      "scene.style({style: 'toon', lines: 50, shadow: 100})   // drawn: flat tones, ink lines; 'realistic' goes back",
      '',
      'even is the flat light of a reference sheet; daylight and softbox show the shape; nocturne, the default, is dark.',
    ],
  },
  render: {
    about: 'pictures: views, sheets, cameras, sizes',
    text: () => [
      'exh render.sheet --views front,three-quarter,left,back,face   every view in one PNG, the cheapest look',
      'exh render face --width 768 --height 768 --out face.png       one view',
      `Views: ${ids('views')}`,
      ...when(takes('run', 'views'), 'exh run character.js --views front,face renders after the script.'),
      '',
      `render: --width and --height ${between('render', 'width')} (768x1024), --transparent, --background '#ffffff'`,
      `  --crop ${values('render', 'crop')}`,
      `  --angle ${values('render', 'angle')}`,
      `  --camera '{"position":[0,1.6,0.6],"target":[0,1.55,0]}'   metres, Y up, the character faces +Z`,
      `render.sheet: --tile-width and --tile-height ${between('render.sheet', 'tileWidth')} (384x512), --columns ${between('render.sheet', 'columns')}`,
      '',
      'The answer has the path of the PNG. Without --out it is under renders/<session>/ in the exhuman home.',
      'Over MCP the picture comes with the answer.',
      'Render small to check and large to deliver. After a change of the face look at face and face-left.',
      'Renders contain Epic Games content: pass the notice on when they are shared.',
    ],
  },
  match: {
    about: 'work toward a reference picture',
    text: () => [
      ...when(
        has('match'),
        'exh match turnaround.png face.png   finds the figures and fits body, pose, face, skin and colors by itself: start here',
        '  --front a.png --left b.png names the pictures; sheet.png@0,0,0.25,1 is a part of one; --height 172 if you know it.',
        '  Plain or simple backgrounds. A minute or two, one undo step. Open the picture in `path`: red is only in the',
        '  reference, blue only on the character.',
        '  remains: what is still off, worst first, each with the call that helps. wears: the clothes and their colors.',
        '  leftAlone: what cloth or hair hides. Set those by eye.',
        '  The portrait also sculpts the face past the sliders and gives the skin. face.likeness and skin.photo do one',
        '  alone: --strength 70 weakens it, none removes it. likeness.off: mm that each feature is off, before and after.',
        '  Got a 3D scan of the head? exh face.likeness head.glb fits the shape to it.',
        'Reference sheets are lit evenly: `exh scene.light even`, before you match colors.',
        'Then dress it: `exh character.get --out hero.js`, add hair, beard and outfit to that script, `exh run hero.js`.',
        'Match again with --only face,skin,colors, hats and glasses off. Leave body out when the clothes are looser than in the picture.',
        '',
        'By hand, or to check:',
      ),
      'exh render.compare reference.png front   the picture, the character and both outlines in one PNG',
      '  overlap: shared area of the outlines, 0..1. null when the backdrop of the picture is not plain.',
      '  bands: both widths from head to foot in % of the height, with arms, torso and legs apart.',
      '  --area 0.4,0,0.2,1 picks one figure of a sheet, as fractions: left,top,width,height.',
      '',
      '1. Take the pose of the picture first (pose.set t for a T-pose sheet), then the height.',
      '2. Compare. Find the band that differs most and change its measurement: across-shoulder, chest, waist,',
      '   high-hip, hip, thigh, calf; inseam for the length of the legs.',
      '3. Compare again, front and left, until no band is off by more than 1.',
      '4. Hair and clothes change the outline: compare the body before you add them.',
      '5. The face: exh face.compare face.png turnaround.png   side by side from the same camera; mean: mm it is off.',
      '   One feature at a time, 10..30 a step. Compare again and undo what made mean rise.',
      'Colors: read #hex values from the picture for skin.set, hair.color and clothing.dye.',
    ],
  },
  qa: {
    about: 'check a character before you deliver it',
    text: () => [
      'exh qa                      measures faults on the posed character, worst first',
      '  ok: true is no errors or warnings. Each finding has code, where, got and fix, a call to try.',
      '  Run the fix, then qa again: one fault can take two or three rounds.',
      '  --min-severity warning    leaves out notes; --only skin-through-garment,hair-in-head picks codes',
      'exh run character.js --qa   runs it after the script',
      'Codes: skin-through-garment garment-through-garment garment-floating feet-below-floor feet-above-floor',
      '  hand-in-body hand-in-garment hair-in-head eyelid-in-eye lashes-in-eye lips-cross target-missed same-slot',
      '  garment-hidden out-of-frame; notes: bare-top bare-bottom unusual-proportions export-pose export-heavy',
      'Run it after body, clothing and pose, and before an export.',
      '',
      'It does not judge likeness, color or taste. Look: exh render.sheet --views front,left,back,face',
      'Proportions in cm: exh render.sheet --views front,left,back --rulers',
      'What did an edit change: `exh snapshot.create before`, make the edit, then `exh render.diff before`',
      '  areas: percent changed per part of the body; diff: the changed values.',
      'After an export for a game: `game.valid` is true and `game.problems` is empty.',
    ],
  },
  export: {
    about: 'GLB, game files, projects, measurements',
    text: () => [
      'exh export glb --out hero.glb       rigged, in the present pose, with clothes and hair',
      'exh export game --bones godot --lod 1,0.5,0.25 --out hero.glb   A-pose, 52 bones, face blendshapes',
      'exh export game --textures none --out hero.glb   no images, closed hair: for toon shaders and very light files',
      'exh session.save hero.exhuman       the project; session.open --path hero.exhuman reopens it',
      'exh body.measure --format csv --out hero.csv   every measurement as a table',
      ...when(takes('run', 'glb'), 'exh run character.js --glb hero.glb --save hero.exhuman does it after the script.'),
      `Formats: ${values('export', 'format')}`,
      '--resolution 512, 1024, 2048 or 4096: texture size. 1024 halves the time and the file.',
      '',
      'For game:',
      `  --bones ${values('export', 'bones')}: ue5 for Unreal, godot for Godot, mixamo for Unity and the web`,
      '  --lod 1,0.5,0.25 are shares of the triangles, 60000,20000 budgets. One file each: hero_LOD0.glb, ...',
      '  --full-body keeps the skin under the clothes, for a game that takes them off',
      `  --hair ${values('export', 'hair')}; --textures ${values('export', 'textures')}; --no-expressions; --twist-bones`,
      '  Read game.valid, game.problems, and the triangles and deviation of each level (metres; 0.002 is hard to see).',
      '',
      '`notices` in the answer are the terms of Epic Games for these files. Pass them on to the person.',
    ],
  },
  sessions: {
    about: 'sessions, undo, snapshots, several agents',
    text: () => [
      'exh session.open --name hero --preset neutral   a new one; --path hero.exhuman a saved one;',
      '  the name alone resumes it, --replace starts over',
      '--session hero or EXH_SESSION picks it for every command. One session is one character.',
      'session.list, session.info, session.reset, session.close hero (--forget deletes it)',
      '',
      'undo, undo 3, redo, history. A run is one step, and an undo is exact.',
      'snapshot.create before-hair, snapshot.restore before-hair, snapshot.diff before-hair, snapshot.list',
      '',
      'Commands on one session run one at a time; different sessions run at once.',
      'Several agents on one character: each adds --as NAME (MCP: agent). Its undo and redo then stay on its own',
      'steps. session.reset, snapshot.restore and an undo without a name change everything: leave them to one agent.',
      'A person can watch and edit in a browser: exh ui --session hero. Read values again before you change them.',
      '',
      'The daemon starts by itself and stops after 20 idle minutes; sessions stay on disk and resume as they were.',
      'Opening takes about 3 s, an edit 20..400 ms, a view 60 ms, a GLB 2..5 s. Keep one session and work in it.',
    ],
  },
  errors: {
    about: 'what an error says and what to do',
    text: () => [
      '{"error":{"code","message","hint","fix"}}, exit code 2 for a wrong call, 1 for the rest.',
      'message: what it got and what is allowed, every mistake of the call at once.',
      'fix: the corrected call, only when it is certain. Run it.',
      '',
      'invalid_input       a wrong option, type, value or id',
      'unknown_command     exh search <words>, or exh describe',
      'no_session          exh session.open --name hero',
      'session_exists      use it, or add --replace to start over',
      'session_busy        many commands wait; try again',
      'page_crashed        exh session.open --name hero brings the last state back',
      'engine_error        the edit was rolled back; the message says why',
      'unavailable         cannot run on this computer; do not try again',
      'not_found           no such file, snapshot or path',
      'setup_required      a person has to run exh setup; stop and ask',
      'terms_required      the same: only a person can accept the terms',
      'daemon_unreachable  see exh daemon.logs; the next command starts it again',
      'unauthorized, internal   see exh doctor and exh daemon.logs',
      '',
      'In a run the hint names the step that failed. Nothing was changed.',
    ],
  },
  setup: {
    about: 'install, terms, checks',
    text: () => [
      'exh doctor          Node, character files, Chrome, GPU and daemon, with a fix for each problem',
      'exh setup --check   what is installed; downloads nothing',
      '',
      'The character files come from Epic Games under the Unreal Engine EULA. `exh setup` prints the terms.',
      'Only the person may accept them. Stop and ask them to run `exh setup` in a terminal.',
      'Never pass --accept-terms for them. No MCP tool can accept them.',
      'It downloads about 440 MB once and keeps it in ~/.exhuman/assets.',
      '',
      'Optional parts that are not installed answer `unavailable`.',
      'EXH_HOME moves the folder for state. EXH_SESSION and EXH_AGENT are the defaults of --session and --as.',
      'Without a GPU renders take seconds instead of milliseconds.',
    ],
  },
}

export function topicNames() {
  return Object.keys(TOPICS)
}

export const topicList = () =>
  Object.entries(TOPICS)
    .map(([name, {about}]) => `${name.padEnd(10)} ${about}`)
    .join('\n')

/** What people type for a topic. */
const ALSO: Readonly<Record<string, string>> = {
  script: 'scripts batch steps',
  character: 'characters preset presets',
  body: 'measurements figure',
  face: 'skin eyes lips makeup expression expressions',
  hair: 'beard brows lashes stubble hairstyle hairstyles',
  clothing: 'clothes garment garments outfit outfits look looks',
  pose: 'poses hands feet joints nails',
  animation: 'animations clip clips motion walk wave mixamo fbx import',
  scene: 'light lighting backdrop toon anime cartoon style',
  render: 'renders views camera',
  match: 'reference compare',
  qa: 'check checks',
  export: 'exports glb game save',
  sessions: 'session snapshot snapshots agents',
  errors: 'error',
  setup: 'install terms',
}

const topicNamed = (name: string) => {
  const key = name.toLowerCase()
  return topicNames().find(topic => topic === key || ALSO[topic]?.split(' ').includes(key))
}

const commandFor = (name: string): CliCommand | undefined => {
  const [first = '', second] = name
    .replace(/^exh\s+/, '')
    .replace(/^([a-z]+)_([a-z_]+)$/, (_, group: string, verb: string) => `${group}.${verb.replaceAll('_', '-')}`)
    .split(/\s+/)
  return resolveCommand(first, second)?.command
}

/** The texts write a call as a function or as a command line. A client of the MCP server writes JSON. */
const forMcp = () => {
  const def = commandNamed('hair.set')!
  const input = {style: 'lob', color: '#3b2417'}
  return `As a tool call, ${callText('cli', def, input)}, or hair.set({...}), is ${callText('mcp', def, input)}. exh run is exh_run.`
}

export function guideText(topic?: string, surface: Surface = 'cli'): string {
  const text = cliText(topic, surface)
  return surface === 'mcp' && /\bexh [a-z]|^[a-z.]+\(\{/m.test(text) ? `${text}\n\n${forMcp()}` : text
}

function cliText(topic: string | undefined, surface: Surface): string {
  const wanted = topic?.trim()
  if (!wanted || wanted === 'start') return start().join('\n')
  if (wanted === 'list' || wanted === 'topics') return topicList()
  if (wanted === 'commands') return commandLines()
  // Several topics in one answer: body,face,hair.
  const several = wanted.split(/[\s,]+/)
  if (several.length > 1 && several.every(part => topicNamed(part) !== undefined))
    return [...new Set(several)].map(part => cliText(part, surface)).join('\n\n')
  // `render` and `export` are both; the topic has more to say.
  const name = topicNamed(wanted)
  if (name) return [`# ${name}: ${TOPICS[name]!.about}`, '', ...TOPICS[name]!.text()].join('\n')
  const command = commandFor(wanted)
  return command ? describeText(command) : searchText(wanted, surface)
}
