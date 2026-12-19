import {createLegLift} from '../extremities/lift.ts'
import {createToeRelax} from '../extremities/relax.ts'
import {restProfile} from '../extremities/rest-profile.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {FocusAngle} from '../types/stage.ts'
import type {FootLiftHost, LegSide, LiftSurface} from '../types/H1.ts'

// Only the display frame is lifted. The fitted model remains the input to
// edits, measurements, history and export. Reverse the same path on a tap.
export function footLift(ctx: FootLiftHost) {
  let leg: LegSide | null | undefined,
    target: LegSide | null | undefined,
    phase = 0,
    request = 0,
    last = 0,
    source: EpicFrame | null | undefined,
    lift: ReturnType<typeof createLegLift> | null | undefined,
    relax: ReturnType<typeof createToeRelax> | null | undefined,
    surface: LiftSurface | null | undefined
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  function bind(frame: EpicFrame, drag = false) {
    source = frame
    lift = createLegLift(ctx.body as EpicEngine, source)
    relax = createToeRelax(ctx.body as EpicEngine, source)
    if (!drag || !surface) {
      const base = source.positions.slice()
      surface = {base, delta: new Float32Array(base.length), scale: 1, pose: {}}
    }
  }
  function show(full = false) {
    const t = phase * phase * (3 - 2 * phase)
    const pose = lift!(source!, leg!, t)
    const frame = {
      ...relax!(pose, leg!, t, restProfile(ctx.s.digits, leg!)),
      airToes: true,
      airToeSide: leg,
      airToeAmount: t,
    }
    const {base, delta} = surface!
    for (let i = 0; i < base.length; i++) delta[i] = frame.positions[i] - base[i]
    ctx.clothing.previewSurface(surface!, frame)
    ctx.stage.update(frame, {...ctx.s.look, bodyEditing: true}, false, !full)
  }
  function cancel(redraw = true) {
    if (!leg) return
    cancelAnimationFrame(request)
    request = phase = last = 0
    leg = target = null
    const frame = source
    lift = relax = source = surface = null
    if (redraw) ctx.stage.update(frame!, ctx.s.look)
  }
  function step(now: number) {
    request = 0
    if (ctx.motion.suspended) {
      last = now
      request = requestAnimationFrame(step)
      return
    }
    try {
      const dt = last ? Math.max(0, now - last) : 0
      last = now
      const delta = reduced() ? 1 : dt / 580
      phase = leg === target ? Math.min(1, phase + delta) : Math.max(0, phase - delta)
      if (!phase && !target) {
        cancel()
        return
      }
      if (!phase && target !== leg) leg = target
      show()
      if (phase < 1 || leg !== target) request = requestAnimationFrame(step)
    } catch (error) {
      cancel()
      ctx.refresh()
      ctx.error(error)
    }
  }
  function closeUp(angle: FocusAngle, side: LegSide) {
    if (ctx.dom.references.active) return ctx.focus('feet')
    ctx.crop = 'feet'
    ctx.footCloseUp = {angle, side}
    ctx.view.focus('feet', angle, true, side)
    ctx.updateView()
  }
  function toggle(side: LegSide) {
    if (ctx.loading || ctx.pending) return
    if (!leg) {
      if (ctx.motion.active) ctx.motion.stop()
      if (ctx.crop !== 'feet') ctx.focus('feet')
      bind(ctx.stage.model as EpicFrame)
      leg = side
    }
    target = target === side ? null : side
    const lens = ctx.footCloseUp
    if (target && lens && lens.side !== side) closeUp(lens.angle, side)
    ctx.refresh()
    if (!request) {
      last = performance.now()
      request = requestAnimationFrame(step)
    }
  }
  // Rebind after a committed edit. During a drag the garment delta must
  // still be relative to the original, unlifted rest of the gesture.
  function update(frame: EpicFrame, drag?: boolean) {
    bind(frame, drag)
    show(true)
  }
  return {
    get active() {
      return !!leg
    },
    get side() {
      return target
    },
    toggle,
    cancel,
    update,
    closeUp,
    refresh() {
      if (leg) show()
    },
  }
}
