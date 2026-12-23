// What the agents are told of one recreation: the study, each part of it, and what the critic said.
import type {RecreateStageId, Ruling, Study} from '@exhuman/contracts'
import {guideText} from '../guide.ts'

/** A part is done when the critic gives it this. */
export const PASS = 8

export type Figure = Study['figures'][number]

/** `/pictures/a.png@0,0,0.25,1`, as `match` takes a part of a picture. */
const at = (pictures: ReadonlyArray<string>, {picture, area}: Figure) =>
  `${pictures[picture - 1]}${area === undefined ? '' : `@${area.join(',')}`}`

const HEADS = ['face', 'face-three-quarter', 'face-left', 'face-right']
const WHOLE = ['front', 'three-quarter', 'left', 'right', 'back']

/** The clearest figure of each of these views, in the order the study has them. */
const clearest = (figures: ReadonlyArray<Figure>, views: ReadonlyArray<string>) =>
  figures.filter(({view}, i) => views.includes(view) && figures.findIndex(other => other.view === view) === i)

/** The views a part is judged by, the clearest first. */
export const figuresFor = (stage: RecreateStageId, figures: ReadonlyArray<Figure>): ReadonlyArray<Figure> => {
  const heads = clearest(figures, HEADS)
  const whole = clearest(figures, WHOLE)
  const some = (wanted: ReadonlyArray<Figure>, instead: ReadonlyArray<Figure>) =>
    wanted.length > 0 ? wanted : instead.length > 0 ? instead : figures.slice(0, 1)
  switch (stage) {
    case 'figure':
    case 'outfit':
      return some(whole, heads).slice(0, 3)
    case 'face':
      return some(heads, whole).slice(0, 3)
    case 'hair':
      return some([...heads.slice(0, 3), ...clearest(figures, ['back', 'face-back']).slice(0, 1)], whole)
    case 'finish':
      return some([...heads.slice(0, 2), ...whole.slice(0, 2)], [])
  }
}

export const studyBrief = (pictures: number, notes: string) =>
  [
    `Study ${pictures === 1 ? 'this picture' : `these ${pictures} pictures`} of one person. They are numbered from 1 in the order they are attached.`,
    ...(notes === '' ? [] : ['', 'The person who asked says:', notes]),
  ].join('\n')

export interface Subject {
  readonly pictures: ReadonlyArray<string>
  readonly study: Study
  readonly notes: string
  readonly height?: number | undefined
}

const TASKS: Readonly<Record<RecreateStageId, {readonly part: string; readonly topics: string; how: string}>> = {
  figure: {
    part: 'the figure: height, build and proportions, the stance, and the base of the skin tone',
    topics: 'match,body,pose',
    how: `- Start with match on the whole-person pictures, only body and pose. It measures the outlines and fits by itself. Loose clothes and long hair hide the body: set by eye what it lists in leftAlone, from what the study says.
- Then compare front and side with render.compare. Look at shoulder width against hips, the length of the legs, the waist, the neck.
- Take the pose of the clearest whole picture, or relaxed when there is none.
- Hair and clothes come later. Give a plain, close outfit if the present one hides the body.`,
  },
  face: {
    part: 'the face: its shape and proportions, eyes, nose, mouth, jaw, skin, marks and age',
    topics: 'match,face',
    how: `- This is what makes it this person, so spend the most care here. Take hair, hats and glasses off first, and use an even light (scene.light even).
- Then run match with only face, skin and colors on every picture that shows the face: the portrait from the front first, then three quarters and profile, or the turnaround as a whole. It fits the sliders, sculpts what they cannot reach and lays the person's own skin over the face. It takes a minute or two. Read likeness.off in the answer: mm per feature, before and after.
- Do not redo by hand what it did. Freckles, moles and blush are in the photo skin already, so add no marks or freckles on top, and leave its shape alone where likeness.off is below 1.
- Then judge by eye with render.compare face at height 1200, from the front, three quarters and the side. Its picture is also in \`path\` of the match, taken from where the photo was taken: trust that one for widths, because a near camera widens the nose. Name the three features that still differ most and mend them with face.set, 5 to 20 a step. Measure with face.compare on the same pictures before and after (\`mean\`: mm it is off), and undo a step that raises it, however good it looks.
- Never run match after that, or it starts again from what you changed. When most of it is off, undo back to it and try with other pictures or parts of them (--strength of face.likeness and skin.photo weakens each).
- What it leaves to you: the brows' shape, lashes, the wetness and lids of the eyes, age lines (face.age), the bare lips.
- A neutral expression, or a trace of the one in the reference when it belongs to the person.`,
  },
  hair: {
    part: 'the hair: cut, length, parting, volume, texture and colour, with brows, lashes and beard',
    topics: 'hair',
    how: `- Start with hair.match on the portrait from the front. It measures the hair in the picture and fits the cut, length, volume, parting, tucks and colour by itself; it takes a minute or two. Its picture is in \`path\`: red is only in the reference, blue only on the character. Go on from its result; curl, wave size, clump and flyaway are left to you.
- Leave the shape of the face alone: it was fitted to the pictures by measuring.
- When it refuses or its cut is of another kind, choose the cut by how the hair falls and how long it is, not by its name. Try two or three that come near, one run each with a face view, and keep the nearest.
- Then groom it: length and volume by zone, parting, bangs, curl, hairline. Settings act together, so do not creep along one of them: render a grid of six quite different combinations of volume, fringe volume, part, tuckLeft and tuckRight, look at them side by side, and go on from the nearest. A value at the end of its range is a sign that another one is wrong.
- How the hair leaves the face counts most: how much forehead, temple and ear shows on each side, and that no lock hangs in front of the face in profile. A sweep that lies on the forehead like a cap wants fringe volume and a tuck of 25 to 45 on its side. Then the colour at root and tip.
- Brows carry much of a likeness: thickness, arch, density and colour. Then lashes and beard or stubble.
- Look from the front, the left and the back.`,
  },
  outfit: {
    part: 'the outfit: every garment and shoe, its cut, colour, fabric and fit',
    topics: 'clothing',
    how: `- Find the nearest garment for each piece, from the inside out, and match its length and fit before its colour.
- Colours as they are in the reference, taken from a lit, matte part of the cloth.
- When there is nothing like a piece, take what has the same outline and colour, and say so.
- Run clothing.settle at the end for loose clothes, then qa, and mend skin that shows through.`,
  },
  finish: {
    part: 'the whole person: how face, hair, body and clothes go together',
    topics: 'scene,qa',
    how: `- Look at the whole and at the face beside the references as if you saw both for the first time. What gives it away as someone else? Mend that, wherever it is.
- Leave the shape of the face alone, whatever the critic says of nose, eyes or jaw: it was fitted by measuring, and hands made it worse each time. Do not run match for the face again: it was fitted without hair. When a face reads too wide or too narrow, change the hair and the light around it.
- Run qa and fix its errors. Take the pose and the expression of the clearest reference.
- Leave it in a light that shows the person well: daylight or softbox.`,
  },
}

export const partOf = (stage: RecreateStageId) => TASKS[stage].part

const studied = (study: Study, stage: RecreateStageId) => {
  const parts = {
    figure: ['figure'],
    face: ['face'],
    hair: ['hair'],
    outfit: ['outfit'],
    finish: ['figure', 'face', 'hair', 'outfit'],
  } as const satisfies Record<RecreateStageId, ReadonlyArray<keyof Study>>
  return parts[stage].map(part => `${part}: ${study[part]}`)
}

/** The first words about a part. The first of all also says who the person is, and where the pictures are. */
export const makeBrief = (stage: RecreateStageId, {pictures, study, notes, height}: Subject, first: boolean) =>
  [
    ...(first
      ? [
          `Recreate this person as closely as you can: ${study.summary}`,
          'We go part by part. After each, a critic who sees only the pictures compares them, so do one part well and leave the others.',
          '',
          'The references, as the path a command takes and the view each shows:',
          ...study.figures.map(figure => `- ${figure.view}: ${at(pictures, figure)}`),
          ...(height === undefined ? [] : [`They are ${height} cm tall.`]),
          ...(notes === '' ? [] : ['', 'The person who asked says, and it goes before the pictures:', notes]),
          ...(study.unknown === '' ? [] : ['', `The pictures do not show: ${study.unknown}`]),
          '',
        ]
      : []),
    `Now make ${partOf(stage)}.`,
    '',
    'What the study found:',
    ...studied(study, stage),
    '',
    'How:',
    TASKS[stage].how,
    '- Stop when another change would not bring it nearer. End with one sentence on what still differs.',
    '',
    'From the guide:',
    guideText(TASKS[stage].topics, 'mcp'),
  ].join('\n')

const faultLines = (ruling: Ruling) => ruling.faults.map(({what, change}, i) => `${i + 1}. ${what} -> ${change}`)

export const reworkBrief = (stage: RecreateStageId, ruling: Ruling | undefined, isBest: boolean) =>
  [
    ...(ruling === undefined
      ? [`Nobody could judge ${partOf(stage)}. Compare it with the references yourself, and mend what differs most.`]
      : [
          `The critic gives ${partOf(stage)} ${ruling.score} of 10; ${PASS} passes. ${ruling.verdict}`,
          '',
          ...faultLines(ruling),
        ]),
    '',
    ...(isBest ? [] : ['The attempt before was nearer, and the character is back at that one. Go on from there.']),
    'The comparison is attached. See for yourself whether the critic is right: mend what is, in this order, and leave what is not. A change of a few units is not seen; make each one count, look, and correct it.',
  ].join('\n')

export const changeBrief = (stage: RecreateStageId, wish: string) =>
  [`The person looked at ${partOf(stage)} and wants this changed:`, wish, '', 'Do that, and keep the rest.'].join('\n')

export const judgeBrief = (
  stage: RecreateStageId,
  {study, notes}: Subject,
  views: ReadonlyArray<string>,
  before: Ruling | undefined,
) =>
  [
    `Judge ${partOf(stage)}.`,
    `The comparisons attached, in order: ${views.join(', ')}.`,
    '',
    'What someone who studied the references wrote:',
    ...studied(study, stage),
    ...(notes === '' ? [] : ['', 'The person who asked wants, and it goes before the pictures:', notes]),
    ...(before === undefined
      ? []
      : [
          '',
          `An earlier attempt got ${before.score}, for these faults. Look whether they are gone:`,
          ...faultLines(before),
        ]),
  ].join('\n')
