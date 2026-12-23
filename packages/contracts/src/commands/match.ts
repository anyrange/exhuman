import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {FilePath, withDefault} from '../primitives.ts'
import {EPIC_NOTICE} from './output.ts'

/** Which side of a person a picture shows. `side` is a profile, whichever way it faces. */
export const MATCH_VIEWS = ['front', 'three-quarter', 'side', 'left', 'right', 'back', 'face'] as const
export const MatchView = Schema.Literals(MATCH_VIEWS)
export type MatchView = typeof MatchView.Type

export const MATCH_PARTS = ['body', 'pose', 'face', 'skin', 'colors'] as const
export const MatchPart = Schema.Literals(MATCH_PARTS)
export type MatchPart = typeof MatchPart.Type

const Fraction = Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 1}))
const picture = (shows: string) =>
  Schema.optionalKey(FilePath.annotate({description: `Picture of ${shows}; add @left,top,width,height to use a part`}))

/** A value before and after the match. */
const Change = Schema.Tuple([Schema.Finite, Schema.Finite])
const ColorChange = Schema.Struct({
  wanted: Schema.String.annotate({description: '#rrggbb in the picture'}),
  off: Change.annotate({description: 'Perceived difference before and after: 2 is just visible, 10 another colour'}),
})

const PhotoSkinNote = Schema.Struct({
  from: Schema.Array(Schema.String).annotate({description: 'The pictures'}),
  strength: Schema.Finite.annotate({description: '0..100'}),
})

export const skinPhoto = defineCommand({
  name: 'skin.photo',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary:
    "Give the face the person's own skin from a portrait: freckles, moles, blush, beard shadow. match does it too.",
  description: [
    'Lays the picture on the face, takes the light of the room out, and leaves out hair, brows, eyes, lips and backdrop.',
    'What is left goes over the skin color: skin.set still sets the tone, and marks from skin.set lie on top.',
    'It is part of the project and of exported GLBs. Fit the face first (match), so that everything lands in its place.',
    'Takes a sharp portrait in even light, from the front or up to three quarters; add more with --also.',
  ].join('\n'),
  input: Schema.Struct({
    picture: Schema.optionalKey(
      FilePath.annotate({
        description:
          'Portrait, or none to remove it; add @left,top,width,height to use a part. Left out: only --strength',
      }),
    ),
    also: Schema.optionalKey(
      Schema.Array(FilePath)
        .check(Schema.isMaxLength(3))
        .annotate({description: 'More portraits of the same person, such as three quarters from each side'}),
    ),
    strength: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100})).annotate({
        description: 'How much of it shows, 100 unless set',
      }),
    ),
  }),
  output: Schema.Struct({photo: Schema.NullOr(PhotoSkinNote)}),
  positional: ['picture'],
  examples: [
    {cli: '--session hero skin.photo face.png'},
    {cli: '--session hero skin.photo face.png --also left.png,right.png --strength 80'},
    {cli: '--session hero skin.photo none'},
  ],
})

const Off = Schema.Record(Schema.String, Schema.Record(Schema.String, Change)).annotate({
  description:
    'How far eyes, brows, nose, mouth and jaw are off in mm, before and after, per view; the outline under side, regions of the head under scan',
})

export const faceLikeness = defineCommand({
  name: 'face.likeness',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  summary: "Sculpt the face after a person's portrait or the 3D scan of a head, past the reach of the sliders.",
  description: [
    'Starts from the face as it is, so fit the sliders first: exh match does both. Looks at the character from where each',
    'picture was taken, moves lids, nose, lips, brows and jaw to their places, and looks again. It refuses when the face',
    'would not get closer. Sliders, age and expressions keep working on top. Sizes the irises too, unless they were set.',
    'Use a sharp portrait from the front. A turnaround sheet adds the depth: three quarters, and the outline of the profile',
    'for nose, lips and chin. A feature that would end further off than before is held back. Take off hats and glasses.',
    'A .glb or .obj of a head works too, alone: a scan, or what a picture-to-3D model made. It is found, turned and scaled',
    'by its face, so any size and side will do, with Y or Z up. Best bald, with a neutral face. likeness.off.scan then lists',
    'how far each region is from the mesh, in mm, before and after. Only the shape is taken: skin.photo takes the skin.',
    'Without a picture, --strength changes how much of it shows; the picture "none" removes it.',
  ].join('\n'),
  input: Schema.Struct({
    picture: Schema.optionalKey(
      FilePath.annotate({
        description: 'Portrait from the front (add @left,top,width,height to use a part), or a .glb or .obj; or none',
      }),
    ),
    also: Schema.optionalKey(
      Schema.Array(FilePath)
        .check(Schema.isMaxLength(3))
        .annotate({description: 'More pictures of the same face, such as three quarters or a turnaround sheet'}),
    ),
    strength: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 0, maximum: 100})).annotate({
        description: 'How much of it shows, 100 unless set',
      }),
    ),
  }),
  output: Schema.Struct({
    likeness: Schema.NullOr(Schema.Struct({...PhotoSkinNote.fields, off: Schema.optionalKey(Off)})),
  }),
  positional: ['picture'],
  examples: [
    {cli: '--session hero face.likeness face.png --also turnaround.png'},
    {cli: '--session hero face.likeness head.glb'},
    {cli: '--session hero face.likeness --strength 70'},
    {cli: '--session hero face.likeness none'},
  ],
})

export const faceCompare = defineCommand({
  name: 'face.compare',
  group: 'face',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  summary:
    "Hold the character's face against pictures of a person: side by side from the same camera, with mm per feature.",
  description: [
    'Finds where each picture was taken from and draws the character from there as it is now, with its hair, clothes and',
    'light, beside the picture at the same size. off lists how far each feature is from its place in mm, for each picture,',
    'measured with hair, hats and glasses hidden; side is the outline of a profile in a turnaround sheet. mean is one number',
    'for all of it: compare it before and after an edit with the same pictures, and undo the edit when it rises.',
    'It measures shape, not colour: look at the picture for skin, brows, eyes and hair. Nothing is changed.',
  ].join('\n'),
  input: Schema.Struct({
    pictures: Schema.Array(FilePath).check(Schema.isMinLength(1), Schema.isMaxLength(4)).annotate({
      description: 'Portrait, more portraits, turnaround sheet; add @left,top,width,height to use a part of one',
    }),
    height: Schema.Int.check(Schema.isBetween({minimum: 256, maximum: 1200}))
      .annotate({description: 'Pixels of the first pair; the sheet is twice as wide'})
      .pipe(withDefault(720)),
    out: Schema.optionalKey(FilePath.annotate({description: 'Where to write the picture'})),
  }),
  output: Schema.Struct({
    path: Schema.String.annotate({description: 'Pairs of reference and character, the main portrait first'}),
    off: Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Finite)).annotate({
      description: 'mm per feature for each picture, named after the file and the side it shows',
    }),
    mean: Schema.Finite.annotate({
      description: 'mm over all features, weighted as face.likeness judges its own rounds. Lower is closer',
    }),
    notice: Schema.String,
  }),
  positional: ['pictures'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero face.compare face.png'},
    {cli: '--session hero face.compare face.png turnaround.png --out compare.png'},
  ],
})

export const match = defineCommand({
  name: 'match',
  group: 'output',
  scope: 'session',
  runsIn: 'page',
  readOnly: false,
  mcp: true,
  summary:
    'Fit the character to reference pictures by itself: body, pose, face, skin and colours. Takes a turnaround sheet and a portrait.',
  description: [
    'Finds the people in each picture and which side they show, then changes measurements, arms and legs, face sliders and',
    'colours until outline, face points and colours agree. One undo step; it never leaves the character worse than before.',
    'A portrait also sculpts the face past the sliders, as face.likeness does, and gives the skin: freckles, moles, blush',
    'and beard shadow, as skin.photo does.',
    'Dress and style the hair first where you can: outlines are compared with what the character wears. Measurements that',
    'cloth or long hair hides stay as they are and are listed in leftAlone. Colours are fitted in the light of the scene.',
    'Pictures need a plain or simple background. --height sets the height in cm; a picture alone only shows proportions.',
  ].join('\n'),
  input: Schema.Struct({
    reference: Schema.optionalKey(FilePath.annotate({description: 'Turnaround sheet, whole person or portrait'})),
    face: picture('the face'),
    front: picture('the front'),
    side: picture('a profile'),
    left: picture("the character's left side (it looks to the left)"),
    right: picture("the character's right side (it looks to the right)"),
    back: picture('the back'),
    view: Schema.optionalKey(MatchView.annotate({description: 'What reference shows, when match gets it wrong'})),
    area: Schema.optionalKey(
      Schema.Tuple([Fraction, Fraction, Fraction, Fraction]).annotate({
        description: 'Part of reference to use, as fractions of its size: left,top,width,height',
      }),
    ),
    only: Schema.optionalKey(Schema.Array(MatchPart).annotate({description: 'Fit only these, e.g. face,colors'})),
    rounds: Schema.Int.check(Schema.isBetween({minimum: 1, maximum: 6}))
      .annotate({description: 'More rounds take longer and fit a little closer'})
      .pipe(withDefault(2)),
    height: Schema.optionalKey(
      Schema.Finite.check(Schema.isBetween({minimum: 135, maximum: 220})).annotate({description: 'Known height in cm'}),
    ),
    out: Schema.optionalKey(FilePath.annotate({description: 'Where to write the comparison picture'})),
  }),
  output: Schema.Struct({
    path: Schema.String.annotate({description: 'Comparison picture: reference, character, outlines'}),
    score: Change.annotate({description: '0..1 over all parts, before and after'}),
    outline: Schema.Record(Schema.String, Change).annotate({description: 'Shared area of the outlines per view, 0..1'}),
    face: Schema.optionalKey(
      Schema.Record(Schema.String, Change).annotate({
        description: 'How far each feature is off, in % of the length from brows to chin',
      }),
    ),
    colors: Schema.optionalKey(Schema.Record(Schema.String, ColorChange)),
    likeness: Schema.optionalKey(Schema.Struct({...PhotoSkinNote.fields, off: Off})),
    skin: Schema.optionalKey(
      PhotoSkinNote.annotate({description: 'Portraits the freckles, moles and blush came from'}),
    ),
    set: Schema.Struct({
      body: Schema.optionalKey(Schema.Record(Schema.String, Change)),
      pose: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.Finite))),
      face: Schema.optionalKey(
        Schema.Record(Schema.String, Change).annotate({description: 'The 12 that changed most; face.params lists all'}),
      ),
      look: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    }),
    leftAlone: Schema.Array(Schema.String).annotate({description: 'Measurements the pictures do not show, and why'}),
    wears: Schema.optionalKey(
      Schema.Record(Schema.String, Schema.String).annotate({description: 'What the person wears, for dressing'}),
    ),
    remains: Schema.Array(Schema.Struct({what: Schema.String, next: Schema.optionalKey(Schema.String)})).annotate({
      description: 'What is still off, worst first, and the call that helps',
    }),
    seconds: Schema.Finite,
    notice: Schema.String,
  }),
  positional: ['reference', 'face'],
  notices: [EPIC_NOTICE],
  examples: [
    {cli: '--session hero match turnaround.png face.png'},
    {cli: '--session hero match front.png --only body,pose --height 172'},
    {cli: '--session hero match --front sheet.png@0,0,0.25,1 --side sheet.png@0.5,0,0.25,1'},
  ],
})

export const matchCommands = [match, faceCompare, faceLikeness, skinPhoto] as const
