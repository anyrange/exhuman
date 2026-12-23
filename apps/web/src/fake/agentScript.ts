// What the scripted agents find and say. The person in it is made up.
import type {RecreateStageId, Ruling, Study} from '@exhuman/contracts'

export const STUDY: Study = {
  adult: true,
  summary: 'A tall woman in her thirties with a long face, a dark chin-length bob and a camel coat.',
  figures: [
    {picture: 1, view: 'face'},
    {picture: 1, view: 'front'},
  ],
  figure: 'Tall and slim, long legs, narrow shoulders that slope a little. About 175 cm.',
  face: 'The lower third is long. High cheekbones, a straight nose with a narrow bridge, and a wide mouth.',
  hair: 'A dark brown bob to the chin, parted on her left, with a slight inward bend at the ends.',
  outfit: 'A knee-length camel wool coat over a black roll-neck, straight dark jeans and black boots.',
  unknown: 'The pictures do not show the back of the coat.',
}

const fault = (what: string, change: string) => ({what, change})

export const RULINGS: Readonly<Record<RecreateStageId, ReadonlyArray<Ruling>>> = {
  figure: [
    {
      score: 6,
      verdict: 'The height is right, but she stands broader than in the picture.',
      faults: [
        fault('The shoulders are a tenth too wide', 'Narrow them by about 3 cm'),
        fault('The legs are a little short', 'Lengthen them by 2 cm'),
      ],
    },
    {score: 8, verdict: 'The same build and stance as in the picture.', faults: []},
  ],
  face: [
    {
      score: 4,
      verdict: 'A pleasant face, but not hers yet.',
      faults: [
        fault('The chin is too short', 'Lengthen the lower third by a finger’s width'),
        fault('The nose is too broad at the bridge', 'Narrow the bridge clearly'),
        fault('The eyes sit too close together', 'Move them apart by 2 mm'),
      ],
    },
    {
      score: 7,
      verdict: 'Now it is the same type of face. The mouth is still too small.',
      faults: [fault('The mouth is a tenth too narrow', 'Widen it, and fill the lower lip a little')],
    },
    {
      score: 6,
      verdict: 'The mouth went too far, and the face lost some of its length.',
      faults: [fault('The mouth is too wide now', 'Take half of the last change back')],
    },
  ],
  hair: [{score: 9, verdict: 'The bob falls and parts as it does in the picture.', faults: []}],
  outfit: [
    {
      score: 8,
      verdict: 'Coat, roll-neck and jeans are all there, in the right colours.',
      faults: [fault('The coat ends a hand above the knee', 'Lengthen it if there is a longer one')],
    },
  ],
  finish: [{score: 8, verdict: 'A friend of hers would know who this is.', faults: []}],
}

interface Move {
  readonly say: string
  readonly script: string
  readonly edits: ReadonlyArray<readonly [command: string, input: object]>
}

export const MOVES: Readonly<Record<RecreateStageId, ReadonlyArray<Move>>> = {
  figure: [
    {
      say: 'She is tall with long legs, so I start with the height and the waist.',
      script: "body.set({height: 175, waist: 68})\nrender('front')",
      edits: [['body.set', {values: {height: 175, waist: 68}}]],
    },
    {
      say: 'The critic is right about the shoulders. I narrow them.',
      script: "body.set({waist: 65, hip: 93})\nrender('front')",
      edits: [['body.set', {values: {waist: 65, hip: 93}}]],
    },
  ],
  face: [
    {
      say: 'The long lower third is what makes this face. I begin there.',
      script: "face.set({chinLength: 18, noseWidth: -12})\nrender('face')",
      edits: [['skin.set', {tone: '#d9a98c'}]],
    },
    {
      say: 'Longer chin, narrower nose, and the eyes further apart.',
      script: "face.set({chinLength: 30, noseBridge: -20, eyeSpacing: 8})\nrender('face')",
      edits: [['skin.set', {tone: '#dcae93'}]],
    },
    {
      say: 'Now the mouth.',
      script: "face.set({mouthWidth: 22, lowerLip: 10})\nrender('face')",
      edits: [['skin.set', {tone: '#deb299'}]],
    },
  ],
  hair: [
    {
      say: 'A dark bob, parted on her left.',
      script: "hair.set({style: 'bob'})\nhair.color('#3b2a22')\nrender('face')",
      edits: [['hair.color', {color: '#3b2a22'}]],
    },
  ],
  outfit: [
    {
      say: 'From the inside out: roll-neck, jeans, then the coat.',
      script: "clothing.look(['rollNeck', 'jeans', 'woolCoat'])\nclothing.settle()\nrender('front')",
      edits: [],
    },
  ],
  finish: [
    {
      say: 'I look at the whole beside the pictures once more, and set daylight.',
      script: "scene.light('daylight')\nqa()\nrender('three-quarter')",
      edits: [['scene.light', {mood: 'daylight'}]],
    },
  ],
}
