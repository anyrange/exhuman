import {estimated, forgetEstimate, pinned} from '../app/fit-targets.ts'
import {breastControls, breastSettings, physicsControls, physicsSettings} from '../epic/breasts.ts'
import {gluteControls, gluteSettings} from '../epic/glutes.ts'
import {surveyReport} from '../survey/index.ts'
import {measurements} from '../app/export.ts'
import type {TissueControl} from '../types/epic.ts'
import type {TissuePhysics, TissueSettings} from '../types/state.ts'
import {character, checkRange, findControl, keyOf, round, rounded} from './controls.ts'
import type {CommandHandlers} from './handler.ts'

type Region = 'breasts' | 'glutes'

// The solver leaves the neck alone when the body gets fuller, and moves it little for a strong one. Setting
// either gives the neck the centimetres below as an estimate, until somebody sets the neck.
const neckPer = {fat: 1.6, muscularity: 0.8}

/** The solved value of a body control; every control has one. */
const valueOf = (values: ArrayLike<number>, id: number): number => values[id] ?? NaN

export const bodyHandlers = {
  'body.params': async (h, input) => {
    const {ctx} = h
    const {body, model} = character(h)
    const fitted = model.creatorValues || model.values,
      bounds = ctx.bounds
    const controls = body.controls
      .filter(c => !input.group || c.group.toLowerCase() === input.group.toLowerCase())
      .map(c => ({
        key: keyOf(c.label),
        id: c.id,
        label: c.label,
        group: c.group,
        unit: c.metric ? 'cm' : '',
        value: round(ctx.s.targets[c.id] ?? valueOf(fitted, c.id)),
        fitted: round(valueOf(fitted, c.id)),
        withSculpt: round(valueOf(model.values, c.id)),
        min: round(bounds[c.id]?.min ?? c.min),
        max: round(bounds[c.id]?.max ?? c.max),
        pinned: pinned(ctx.s, String(c.id)),
        estimated: estimated(ctx.s, String(c.id)),
        readOnly: !!c.diagnostic || !!ctx.fixed,
      }))
    const pinnedCount = Object.keys(ctx.s.targets).filter(id => pinned(ctx.s, id)).length
    if (!input.detail) return {controls, pinnedCount}
    const shape = (key: Region, list: readonly TissueControl[]) => ({
      side: 'left/right/both',
      controls: list.map(c => ({
        key: c.id,
        label: c.label,
        min: c.min,
        max: c.max,
        unit: c.unit ?? '%',
        left: ctx.s.detail[key]?.left?.[c.id] ?? null,
        right: ctx.s.detail[key]?.right?.[c.id] ?? null,
      })),
    })
    return {
      controls,
      pinnedCount,
      detail: {
        muscleDefinition: {
          available: !!ctx.runtime.athletic,
          value: ctx.s.detail.muscleDefinition ?? 0,
          min: 0,
          max: 100,
          reason: ctx.runtime.athletic
            ? undefined
            : 'Needs the optional Athletic body source, which exhuman setup does not install.',
        },
        breasts: shape('breasts', breastControls),
        glutes: shape('glutes', gluteControls),
      },
    }
  },

  'body.set': async (h, input) => {
    const {ctx} = h
    const {body, model} = character(h)
    const list = body.controls
    const pins = (input.pin ?? []).map(key => findControl(list, key, 'body control'))
    const entries = Object.entries(input.values).map(([key, value]) => {
      const c = findControl(list, key, 'body control')
      if (c.diagnostic) throw Error(c.label + ' is a read-only diagnostic.')
      const b = ctx.bounds[c.id] ?? c
      // Bounds are reported rounded to 0.01, so a value read back from
      // body.params (or a slider at its end) may sit just outside: clamp it.
      const tol = 0.006
      if (!input.force && (value < b.min - tol || value > b.max + tol)) {
        throw Error(
          c.label +
            ' must be within ' +
            round(b.min) +
            '–' +
            round(b.max) +
            (c.metric ? ' cm' : '') +
            ' for this body (pass --force true to override).',
        )
      }
      return [c, input.force ? value : Math.min(b.max, Math.max(b.min, value))] as const
    })
    if (ctx.fixed) throw Error('This body is a fixed (non-parametric) shape. Convert it in the editor first.')
    const fitted0 = model.creatorValues || model.values
    const byKey = (key: string) => list.find(c => keyOf(c.label) === key)
    const neck = byKey('neck')
    const follows =
      neck &&
      entries.some(([c]) => keyOf(c.label) in neckPer) &&
      !pinned(ctx.s, String(neck.id)) &&
      ![...entries.map(e => e[0]), ...pins].includes(neck)
        ? neck
        : undefined
    await h.edit(
      s => {
        for (const c of pins) {
          forgetEstimate(s, String(c.id))
          s.targets[c.id] ??= valueOf(fitted0, c.id)
        }
        for (const [c, value] of entries) {
          forgetEstimate(s, String(c.id))
          s.targets[c.id] = value
        }
        if (follows && estimated(s, String(follows.id))) {
          forgetEstimate(s, String(follows.id))
          delete s.targets[follows.id]
        }
      },
      {measure: true, ...(entries[0] && {measurementId: entries[0][0].id})},
    )
    if (follows) {
      const {model: free} = character(h)
      const more = Object.entries(neckPer).reduce((sum, [key, cm]) => {
        const c = byKey(key)
        return sum + (c ? (ctx.s.targets[c.id] ?? 0) * cm : 0)
      }, 0)
      const b = ctx.bounds[follows.id] ?? follows
      const target = Math.min(b.max, Math.max(b.min, valueOf(free.creatorValues || free.values, follows.id) + more))
      if (more)
        await h.edit(
          s => {
            s.targets[follows.id] = target
            s.fitTargets = {...s.fitTargets, [follows.id]: target}
          },
          {measure: true},
        )
    }
    const solved = character(h).model
    const fitted = solved.creatorValues || solved.values
    const values: Record<string, unknown> = {}
    for (const c of [...entries.map(e => e[0]), ...pins, ...(follows ? [follows] : [])]) {
      values[keyOf(c.label)] = {
        target: rounded(ctx.s.targets[c.id]),
        fitted: round(valueOf(fitted, c.id)),
        unit: c.metric ? 'cm' : '',
        pinned: pinned(ctx.s, String(c.id)),
      }
    }
    const missed = entries.flatMap(([c, value]) => {
      const got = valueOf(fitted, c.id)
      return Math.abs(got - value) > (c.metric ? 0.5 : 0.15)
        ? [`${keyOf(c.label)} is ${round(got)}, not ${round(value)}`]
        : []
    })
    return {values, height: round(valueOf(fitted, 0)), ...(missed.length ? {missed} : {})}
  },

  'body.pin': async (h, input) => {
    const {ctx} = h
    const {body, model} = character(h)
    const list = input.keys.map(k => findControl(body.controls, k, 'body control'))
    const values = model.creatorValues || model.values
    await h.edit(
      s => {
        for (const c of list) {
          if (c.diagnostic) continue
          forgetEstimate(s, String(c.id))
          if (input.off) delete s.targets[c.id]
          else s.targets[c.id] ??= valueOf(values, c.id)
        }
      },
      {measure: true},
    )
    return {pinned: body.controls.filter(c => pinned(ctx.s, String(c.id))).map(c => keyOf(c.label))}
  },

  'body.unpin-all': async h => {
    const {ctx} = h
    const before = Object.keys(ctx.s.targets).filter(id => pinned(ctx.s, id)).length
    await h.edit(
      s => {
        for (const id in s.targets) if (pinned(s, id)) delete s.targets[id]
      },
      {measure: true, resetFit: !ctx.s.ranges?.creatorFit},
    )
    return {cleared: before}
  },

  'body.detail': async (h, input) => {
    const {ctx} = h
    if (input.region === 'muscleDefinition') {
      if (!ctx.runtime.athletic)
        throw Error('Muscle definition needs the optional Athletic body source, which is not installed.')
      const value = Number(Object.values(input.values)[0] ?? 0)
      await h.edit(
        s => {
          if (value) s.detail.muscleDefinition = value
          else delete s.detail.muscleDefinition
        },
        {definition: true},
      )
      return {region: input.region, values: {value: ctx.s.detail.muscleDefinition ?? 0}}
    }
    const physics = input.region.startsWith('physics-')
    const key: Region = input.region.endsWith('breasts') ? 'breasts' : 'glutes'
    // Physics values outside 0–100 are clamped, not refused.
    const controls: ReadonlyArray<{id: string; label: string; min: number; max: number}> = physics
      ? physicsControls.map(c => ({...c, min: -Infinity, max: Infinity}))
      : key === 'breasts'
        ? breastControls
        : gluteControls
    const validate = key === 'breasts' ? breastSettings : gluteSettings
    const entries = Object.entries(input.values).map(
      ([k, v]) => [findControl(controls, k, key + ' control'), v] as const,
    )
    for (const [c, v] of entries) checkRange(c.label, v, c)
    const sides = input.side === 'both' ? (['left', 'right'] as const) : [input.side]
    await h.edit(
      s => {
        const shape: TissueSettings = (s.detail[key] ??= {})
        shape.physics ??= physicsSettings(undefined)
        if (physics) {
          const values = Object.fromEntries(entries.map(([c, v]) => [c.id, v])) as Partial<TissuePhysics>
          shape.physics = {...physicsSettings(shape.physics || undefined), ...values}
        } else for (const side of sides) for (const [c, v] of entries) (shape[side] ??= {})[c.id] = v
        const result = validate(shape)
        if (result) s.detail[key] = result
        else delete s.detail[key]
      },
      {torso: key},
    )
    return {region: input.region, values: ctx.s.detail[key] ?? null}
  },

  'body.measure': (h, input) => {
    const {ctx} = h
    if (input.format === 'csv') return {csv: measurements(ctx)}
    const {body, model, head} = character(h)
    const fitted = model.creatorValues || model.values
    const controls = body.controls.map(c => ({
      key: keyOf(c.label),
      label: c.label,
      group: c.group,
      unit: c.metric ? 'cm' : '',
      target: rounded(ctx.s.targets[c.id]),
      fitted: round(valueOf(fitted, c.id)),
      withSculpt: round(valueOf(model.values, c.id)),
      min: round(ctx.bounds[c.id]?.min ?? c.min),
      max: round(ctx.bounds[c.id]?.max ?? c.max),
      readOnly: !!c.diagnostic,
    }))
    const face = head.measure(model).map(g => ({label: g.label, unit: 'mm', value: round(g.value)}))
    if (!input.survey) return {controls, face}
    const survey = surveyReport(body, model).map(({id, label, status, unit, value, target, delta, method}) => ({
      id,
      label,
      status,
      unit,
      value: rounded(value),
      target: rounded(target),
      delta: rounded(delta),
      method,
    }))
    return {controls, face, survey}
  },
} satisfies CommandHandlers
