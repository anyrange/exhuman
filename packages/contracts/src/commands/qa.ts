import * as Schema from 'effect/Schema'
import {defineCommand} from '../command.ts'
import {withDefault} from '../primitives.ts'

export const QA_SEVERITIES = ['error', 'warning', 'info'] as const
export const QaSeverity = Schema.Literals(QA_SEVERITIES)
export type QaSeverity = typeof QaSeverity.Type

/** What `exh qa` can report. Codes are stable: agents match on them. */
export const QA_CODES = {
  'skin-through-garment': 'skin shows through the clothes over it, a neckline or collar included',
  'garment-through-garment': 'an inner garment comes through the outer one',
  'garment-floating': 'a garment stands off the body and no longer fits it',
  'feet-below-floor': 'feet or shoes sink into the floor',
  'feet-above-floor': 'nothing touches the floor',
  'hand-in-body': 'a hand or forearm is inside the body',
  'hand-in-garment': 'a hand is inside clothes that are not its sleeve',
  'hair-in-head': 'hair runs through the head or the shoulders',
  'eyelid-in-eye': 'an eyeball comes through its lid',
  'lashes-in-eye': 'lashes go into the eyeball',
  'lips-cross': 'the lips go through each other',
  'target-missed': 'the body solver could not reach a measurement you asked for',
  'same-slot': 'two visible garments for the same place',
  'garment-hidden': 'a garment is in the outfit but hidden, and nothing replaces it',
  'out-of-frame': 'the default front view cuts something off',
  'bare-top': 'nothing worn above the waist',
  'bare-bottom': 'nothing worn below the waist',
  'unusual-proportions': 'outside the usual range of people; fine when intended',
  'export-pose': 'export glb would bind the skeleton in this pose',
  'export-heavy': 'a game export will have many triangles',
} as const
export type QaCode = keyof typeof QA_CODES
const codes = Object.keys(QA_CODES) as [QaCode, ...QaCode[]]
export const QaCode = Schema.Literals(codes)

export const QaFinding = Schema.Struct({
  code: QaCode,
  severity: QaSeverity,
  message: Schema.String,
  where: Schema.String.annotate({description: 'Body region, garment or control'}),
  got: Schema.String.annotate({description: 'What was measured'}),
  fix: Schema.optionalKey(Schema.String.annotate({description: 'An exh call to try; run qa again after it'})),
})
export type QaFinding = typeof QaFinding.Type

export const qa = defineCommand({
  name: 'qa',
  group: 'output',
  scope: 'session',
  runsIn: 'page',
  readOnly: true,
  mcp: true,
  summary:
    'Find faults without looking: skin through clothes, clothes through clothes, hands in the body, missed measurements. Each with a fix.',
  description: [
    'Measured on the posed meshes, worst first. ok is true when nothing is an error or a warning. Codes:',
    ...codes.map(code => `  ${code}: ${QA_CODES[code]}`),
  ].join('\n'),
  input: Schema.Struct({
    only: Schema.optionalKey(Schema.Array(QaCode).annotate({description: 'Check only these codes'})),
    minSeverity: QaSeverity.annotate({description: 'Leave out what is less severe'}).pipe(withDefault('info')),
  }),
  output: Schema.Struct({
    ok: Schema.Boolean.annotate({description: 'No error and no warning'}),
    findings: Schema.Array(QaFinding),
  }),
  examples: [
    {cli: '--session hero qa'},
    {cli: '--session hero qa --min-severity warning'},
    {cli: '--session hero qa --only skin-through-garment,hand-in-body'},
  ],
})

export const qaCommands = [qa] as const
