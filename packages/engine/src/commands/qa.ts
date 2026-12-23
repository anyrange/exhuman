import {estimated} from '../app/fit-targets.ts'
import {QA_SEVERITIES, type QaCode} from '@exhuman/contracts'
import type {PerspectiveCamera} from 'three'
import type {EngineApi} from '../host/page-api.ts'
import {drawnChecks, type Found} from '../qa/checks.ts'
import {readDrawn, type Drawn} from '../qa/scene.ts'
import {exportNotes, outfit, outOfFrame, targetsMissed, unusualProportions, type FrontView} from '../qa/state.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import {character, keyOf} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

/** The aspect of a picture that `render` makes when no size is given. */
const ASPECT = 768 / 1024

/** The camera of `exh render front`. It follows `focus` of `studio/view.ts`. */
function frontView({ctx: {stage}}: EngineApi, {skin}: Drawn): FrontView {
  const {geometry} = stage.figure,
    box = geometry.boundingBox,
    p = skin.surface.positions
  let [left, right, top] = [Infinity, -Infinity, 0]
  if (box) [left, right, top] = [box.min.x, box.max.x, box.max.y]
  else
    for (let i = 0; i < p.length; i += 3) {
      left = Math.min(left, p[i]!)
      right = Math.max(right, p[i]!)
      top = Math.max(top, p[i + 1]!)
    }
  const half = Math.tan(((stage.camera as PerspectiveCamera).fov * Math.PI) / 360),
    size = Math.max(top / stage.padding(), ((right - left) * 1.21) / ASPECT)
  return {
    x: (left + right) * 0.32,
    y: top * 0.482,
    distance: size / (2 * half),
    halfHeight: half,
    halfWidth: half * ASPECT,
  }
}

const count = (indices: ArrayLike<number>): number => indices.length / 3

function stateFindings(h: EngineApi, body: EpicEngine, model: EpicFrame, drawn: Drawn): [QaCode[], () => Found[]][] {
  const {s} = h.ctx,
    solved = model.creatorValues ?? model.values
  const items = s.wardrobe?.items ?? []
  return [
    [
      ['target-missed'],
      () =>
        targetsMissed(
          body.controls.flatMap(({id, label, metric, diagnostic}) => {
            const asked = s.targets[id],
              got = solved[Number(id)]
            return typeof asked === 'number' && got !== undefined && !diagnostic && !estimated(s, String(id))
              ? {key: keyOf(label), metric: !!metric, asked, got}
              : []
          }),
        ),
    ],
    [
      ['unusual-proportions'],
      () =>
        unusualProportions(key => {
          const control = body.controls.find(({label}) => keyOf(label) === key)
          return control && solved[Number(control.id)]
        }),
    ],
    [['same-slot', 'garment-hidden', 'bare-top', 'bare-bottom'], () => outfit(items, s.look.clothing !== false)],
    [['out-of-frame'], () => outOfFrame(drawn, frontView(h, drawn))],
    [
      ['export-pose', 'export-heavy'],
      () =>
        exportNotes(
          drawn,
          [drawn.skin, ...drawn.worn].reduce((sum, {surface}) => sum + count(surface.indices), 0),
        ),
    ],
  ]
}

export const qaHandlers = {
  qa: (h, {only, minSeverity}) => {
    const {body, model} = character(h),
      wanted = (code: QaCode) => !only || only.includes(code),
      rank = ({severity}: {severity: Found['severity']}) => QA_SEVERITIES.indexOf(severity),
      least = QA_SEVERITIES.indexOf(minSeverity)
    const drawn = readDrawn(h, body, model)
    const list = [
      ...drawnChecks.map(({codes, check}) => [codes, () => check(drawn)] as const),
      ...stateFindings(h, body, model, drawn),
    ].flatMap(([codes, check]) => (codes.some(wanted) ? check() : []))
    const findings = list
      .filter(finding => wanted(finding.code) && rank(finding) <= least)
      .sort((a, b) => rank(a) - rank(b) || b.weight - a.weight)
      .map(({code, severity, message, where, got, fix}) => ({
        code,
        severity,
        message,
        where,
        got,
        ...(fix && {fix}),
      }))
    return {ok: findings.every(({severity}) => severity === 'info'), findings}
  },
} satisfies CommandHandlers
