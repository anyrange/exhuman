import type {Recreation, RecreateAttempt, RecreateStage, RecreateStageId} from '@exhuman/contracts'

export const PARTS: Readonly<Record<RecreateStageId, {readonly name: string; readonly about: string}>> = {
  figure: {name: 'Figure', about: 'Height, build and posture'},
  face: {name: 'Face', about: 'Features, age and skin'},
  hair: {name: 'Hair', about: 'Cut, colour, brows and beard'},
  outfit: {name: 'Outfit', about: 'Clothes, shoes and accessories'},
  finish: {name: 'Finish', about: 'A last look at the whole person'},
}

const lower = (id: RecreateStageId) => (id === 'finish' ? 'the last details' : `the ${PARTS[id].name.toLowerCase()}`)

/** The part that is worked on, judged, or waits for the person. */
export const activeStage = ({stages}: Recreation): RecreateStage | undefined =>
  stages.find(({state}) => state === 'making' || state === 'judging' || state === 'asking' || state === 'stopped')

/** What happens now, in one line. It is also read aloud. */
export const statusLine = (recreation: Recreation): string => {
  const active = activeStage(recreation)
  switch (recreation.state) {
    case 'studying':
      return 'Studying your photos'
    case 'asking':
      return recreation.question === undefined
        ? 'Waiting for you'
        : `Waiting for you: ${lower(recreation.question.stage)}`
    case 'done':
      return 'Done'
    case 'failed':
      return 'It could not finish'
    case 'stopped':
      return 'Stopped'
    case 'working': {
      if (active === undefined) return 'Getting ready for the next part'
      if (active.state === 'judging') return `Comparing ${lower(active.id)} with your photos`
      return active.attempts.length === 0
        ? `Making ${lower(active.id)}`
        : `Improving ${lower(active.id)}, try ${active.attempts.length + 1}`
    }
  }
}

/** The attempt that speaks for a part: the kept one, else the newest with something to see. */
export const shownAttempt = ({attempts, kept}: RecreateStage): RecreateAttempt | undefined =>
  attempts.find(({number}) => number === kept) ??
  attempts.findLast(({pictures}) => pictures.length > 0) ??
  attempts.at(-1)

const STATES: Readonly<Record<RecreateStage['state'], string>> = {
  waiting: 'Not started',
  making: 'Being made',
  judging: 'Being compared',
  asking: 'Waits for you',
  done: 'Done',
  stopped: 'Stopped',
}
export const stateWord = ({state}: RecreateStage) => STATES[state]

export const isRunning = ({state}: Recreation) => state === 'studying' || state === 'working' || state === 'asking'

const HEIGHT = {min: 135, max: 220}

/** A height as it is typed: empty is unknown. */
export const readHeight = (typed: string): {readonly height?: number; readonly problem?: string} => {
  const text = typed
    .trim()
    .replace(',', '.')
    .replace(/\s*cm$/i, '')
  if (text === '') return {}
  const height = Number(text)
  return height >= HEIGHT.min && height <= HEIGHT.max
    ? {height}
    : {problem: `A height in centimetres, from ${HEIGHT.min} to ${HEIGHT.max}.`}
}
