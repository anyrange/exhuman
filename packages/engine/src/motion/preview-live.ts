import {animateIdentity} from './frame.ts'
import {loadRoutine} from './routines.ts'
import type {BodyFrame, EpicFrame} from '../types/frame.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EditorContext} from '../types/context.ts'
import type {PlayableClip} from '../types/B12.ts'

// While the worker is solving cloth, use the same routine sampler, rig,
// face and planted stance as preview-section. Ordinary playback supplies
// the live garment groups and lock solver. Never publish these frames.
export async function liveRoutine(
  ctx: Pick<EditorContext, 'runtime' | 'model' | 's' | 'dynamics'>,
  template: string,
  load: (id: string, get: undefined, names: string[] | undefined) => Promise<PlayableClip> = loadRoutine,
  animate = animateIdentity,
) {
  const clip = await load(template, undefined, (ctx.runtime.root as EpicEngine).head!.rawControls)
  const {length, fps} = clip
  let actor: ReturnType<typeof animateIdentity>,
    binding: BodyFrame | undefined,
    frame: EpicFrame | undefined,
    at: number | undefined
  function pose(time: number, force = false): EpicFrame | null | undefined {
    if (ctx.model !== binding) {
      binding = ctx.model
      actor = animate(ctx.runtime.root as EpicEngine, binding as EpicFrame, ctx.s, clip, {ground: false})
      at = undefined
    }
    // Do not run the live garment and pressure passes at monitor refresh
    // rate. Skip overdue samples instead of doing catch-up work on the UI.
    const t = Math.round(time * fps) / fps
    if (t === at) return force ? frame : null
    const seek = at === undefined || t < at || t - at > 0.2
    const source = actor.pose(t, seek)
    // @ts-expect-error app/dynamics.ts (P2) is untyped: update's trailing checkpoint has no default
    const model = ctx.dynamics.update(source, t, seek)
    frame = {...model, hairPlayback: true, routinePreview: true}
    at = t
    return frame
  }
  return {
    provisional: true,
    template,
    length,
    fps,
    pose,
    get model() {
      return frame
    },
  }
}
