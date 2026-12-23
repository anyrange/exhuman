// The checks of `exh qa` that read the project: what is worn, what was asked for, what an export will do.
import type {QaCode, QaSeverity} from '@exhuman/contracts'
import {conflicts, garmentSlot} from '../clothing/definitions.ts'
import type {GarmentItem} from '../types/state.ts'
import {bent, type Found} from './checks.ts'
import {at} from './mesh.ts'
import type {Drawn} from './scene.ts'

const say = (
  code: QaCode,
  severity: QaSeverity,
  message: string,
  where: string,
  got: string,
  fix?: string,
  weight = 0,
): Found => ({code, severity, message, where, got, weight, ...(fix && {fix})})

export interface Asked {
  readonly key: string
  readonly metric: boolean
  readonly asked: number
  readonly got: number
}

/** The solver takes the nearest body it can reach. The tolerance is that of `body.set`. */
export const targetsMissed = (targets: readonly Asked[]): Found[] =>
  targets
    .filter(({asked, got, metric}) => Math.abs(asked - got) > (metric ? 0.5 : 0.15))
    .map(({key, asked, got, metric}) => {
      const unit = metric ? ' cm' : '',
        [wanted, reached] = [asked, got].map(value => Math.round(value * 100) / 100) as [number, number]
      return say(
        'target-missed',
        // A hip of 105 instead of 106 cm is worth a note, not a repair.
        metric && Math.abs(asked - got) < 0.02 * asked ? 'info' : 'warning',
        `The body cannot reach ${key} ${wanted}${unit} with the other measurements`,
        key,
        `${reached}${unit}, asked ${wanted}${unit}`,
        `exh body.set ${key}=${reached}`,
        Math.abs(asked - got) / Math.max(1, Math.abs(asked)),
      )
    })

const ratios = [
  {name: 'waist to hip', of: 'waist', to: 'hip', min: 0.6, max: 1.1},
  {name: 'waist to height', of: 'waist', to: 'height', min: 0.34, max: 0.75},
  {name: 'inseam to height', of: 'inseam', to: 'height', min: 0.39, max: 0.5},
  {name: 'shoulders to height', of: 'across-shoulder', to: 'height', min: 0.155, max: 0.25},
] as const

export function unusualProportions(value: (key: string) => number | undefined): Found[] {
  const height = value('height')
  const tall =
    height !== undefined && (height < 145 || height > 205)
      ? [say('unusual-proportions', 'info', 'Height is unusual for an adult', 'height', `${Math.round(height)} cm`)]
      : []
  return [
    ...tall,
    ...ratios.flatMap(({name, of, to, min, max}) => {
      const [a, b] = [value(of), value(to)]
      if (a === undefined || !b || (a / b >= min && a / b <= max)) return []
      return say(
        'unusual-proportions',
        'info',
        `The ${name} ratio is unusual`,
        of,
        `${(a / b).toFixed(2)}, usual ${min} to ${max}`,
      )
    }),
  ]
}

const refOf = (item: GarmentItem, items: readonly GarmentItem[]): string => {
  const preset = item.preset ?? item.type
  return items.filter(other => (other.preset ?? other.type) === preset).length > 1 ? item.id : preset
}
const nameOf = (item: GarmentItem): string => item.name ?? item.type

/** Nothing here is wrong with the meshes: garments that hide each other's work, or are not shown at all. */
export function outfit(items: readonly GarmentItem[], clothed: boolean): Found[] {
  const shown = clothed ? items.filter(({visible}) => visible) : [],
    list: Found[] = []
  shown.forEach((item, i) => {
    for (const other of shown.slice(i + 1))
      if (conflicts(item.type, other.type))
        list.push(
          say(
            'same-slot',
            'warning',
            `${nameOf(item)} and ${nameOf(other)} are worn in the same place`,
            garmentSlot(item.type) ?? 'whole',
            'both visible',
            `exh clothing.visible ${refOf(other, items)} false`,
          ),
        )
  })
  if (!clothed && items.length)
    list.push(
      say(
        'garment-hidden',
        'warning',
        'All clothes are switched off',
        'outfit',
        `${items.length} garments`,
        'exh clothing.visible all true',
      ),
    )
  else
    for (const item of items)
      if (!item.visible && !shown.some(other => conflicts(item.type, other.type)))
        list.push(
          say(
            'garment-hidden',
            'warning',
            `${nameOf(item)} is in the outfit but hidden`,
            refOf(item, items),
            'not visible',
            `exh clothing.visible ${refOf(item, items)} true`,
          ),
        )
  const covers = (...slots: string[]) => shown.some(({type}) => slots.includes(garmentSlot(type) ?? ''))
  if (!covers('top', 'base', 'dress'))
    list.push(say('bare-top', 'info', 'Nothing is worn above the waist', 'chest', 'skin', 'exh catalog.list garments'))
  if (!covers('bottom', 'dress'))
    list.push(
      say('bare-bottom', 'info', 'Nothing is worn below the waist', 'hips', 'skin', 'exh catalog.list garments'),
    )
  return list
}

/** A camera that looks along -z, as the front view does. */
export interface FrontView {
  readonly x: number
  readonly y: number
  readonly distance: number
  /** Half of what the camera sees at a distance of one metre. */
  readonly halfHeight: number
  readonly halfWidth: number
}

/** How far the drawn character reaches out of the picture, as a share of half its size. */
export function outOfFrame({skin, worn, hair}: Drawn, view: FrontView): Found[] {
  const over = {top: 0, bottom: 0, left: 0, right: 0}
  for (const positions of [
    skin.surface.positions,
    ...worn.map(({surface}) => surface.positions),
    hair?.positions ?? [],
  ])
    for (let v = 0; 3 * v < positions.length; v += 3) {
      const [x, y, z] = at(positions, v),
        far = view.distance - z
      const [u, w] = [(x - view.x) / (far * view.halfWidth), (y - view.y) / (far * view.halfHeight)]
      over.right = Math.max(over.right, u - 1)
      over.left = Math.max(over.left, -u - 1)
      over.top = Math.max(over.top, w - 1)
      over.bottom = Math.max(over.bottom, -w - 1)
    }
  const sides = Object.entries(over).filter(([, share]) => share > 0)
  if (!sides.length) return []
  return [
    say(
      'out-of-frame',
      'warning',
      'The default front view cuts the character off',
      sides.map(([side]) => side).join(', '),
      sides.map(([side, share]) => `${Math.ceil(share * 50)} % over the ${side}`).join(', '),
      'exh render front --crop far',
    ),
  ]
}

const HEAVY = 400_000

export function exportNotes(drawn: Drawn, triangles: number): Found[] {
  return [
    ...(bent(drawn)
      ? [
          say(
            'export-pose',
            'info',
            'export glb binds the skeleton in this pose; export game uses an A-pose',
            'export',
            drawn.pose.name,
            'exh export game',
          ),
        ]
      : []),
    ...(triangles > HEAVY
      ? [
          say(
            'export-heavy',
            'info',
            'A game export will be heavy without detail levels',
            'export',
            `about ${Math.round(triangles / 1000)}k triangles`,
            'exh export game --lod 1,0.5,0.25',
          ),
        ]
      : []),
  ]
}
