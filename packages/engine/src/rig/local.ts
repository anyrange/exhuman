import type {EditorState, RigSettings} from '../types/state.ts'
import type {DocumentSlice, MotionSlice, RuntimeSlice, StageSlice} from '../types/context.ts'
import type {HeadedEngine, MotionClip, RigFrame, RigUi} from '../types/rig.ts'
import type {GameGlbOptions, GameLevel, GlbOptions} from '../types/studio.ts'
import {writeDNA} from '../epic/package-writer.ts'
import {loadRoutine} from '../motion/routines.ts'
import {getAsset, saveAsset, normalizeProject} from '../app/storage.ts'
import {checkRig, neutralState, detachRig, modes, rigSignature} from './schema.ts'
import {fittedShapes, decodeShapes, transientShapes} from './morphs.ts'
import {loadClip} from '../motion/clip.ts'
import {findClips} from '../motion/library.ts'
import {gameGlbs, glb, posedRig} from '../studio/rig-export.ts'
import {joinRig} from './combined.ts'
import {withBakedHair} from '../hair-studio/bake.ts'

function progress(ctx: Pick<RigUi, 'dom'>): (label: string) => Promise<void> {
  let tick = 0
  return async (label: string): Promise<void> => {
    ctx.dom.busy.textContent = label
    if (performance.now() - tick > 65) {
      await new Promise(resolve => setTimeout(resolve, 8))
      tick = performance.now()
    }
  }
}
async function attach(s: EditorState, key: string, bytes: Uint8Array, name: string): Promise<void> {
  s.attachments[key] = await saveAsset(bytes, name, {bytes: bytes.byteLength})
}
export async function buildRig(
  ctx: RigUi &
    Pick<DocumentSlice, 's' | 'snapshot' | 'replace' | 'saveId' | 'notify' | 'resolution'> &
    Pick<RuntimeSlice, 'runtime' | 'fitIdentity' | 'library'> &
    Pick<StageSlice, 'stage' | 'draw'> &
    Pick<MotionSlice, 'motion'>,
  mode: RigSettings['mode'],
): Promise<void> {
  if (!modes.includes(mode) || ctx.s.engine !== 'epic') throw Error('Choose a supported MetaHuman rig.')
  const step = progress(ctx)
  ctx.motion.stop()
  const s = detachRig(ctx.snapshot())
  const neutral = neutralState(s),
    b = ctx.runtime.root as HeadedEngine
  try {
    const m = ctx.fitIdentity(false, neutral)
    const rig = joinRig(posedRig(b, m), b, m as RigFrame, neutral.head)
    rig.skeleton.dispose()
    await step('Calibrating the neutral body…')
    const body = await writeDNA(b, 'body', m, neutral)
    await step('Calibrating the face…')
    const face = await writeDNA(b, 'face', m, neutral)
    if (mode === 'shapes') {
      const bytes = await fittedShapes(b.head, neutral.head, (i, n) => step('Fitting expressions · ' + i + ' / ' + n))
      await attach(s, 'rigShapes', bytes, 'expressions.ark.gz')
    }
    await step('Saving rig data…')
    await attach(s, 'rigBody', body, 'body.dna')
    await attach(s, 'rigFace', face, 'face.dna')
    s.rig = {
      version: 1,
      mode,
      signature: await rigSignature({...s, rig: {mode}}),
      options: {multi: !!ctx.rigMulti, reel: false, clip: null},
    }
    // The same validation path used on reopen catches nonportable recipes.
    await checkRig(normalizeProject(s, ctx.library), getAsset)
  } finally {
    ctx.draw()
    ctx.repaint()
  }
  await ctx.replace(s, {fit: false, keep: true, id: ctx.saveId, tab: 'Pose', sub: 'Rigging'})
  ctx.notify('Rig ready · ' + (mode === 'shapes' ? '1,185 joints and 51 expressions' : '1,185 joints'))
}
export async function removeRig(ctx: Pick<DocumentSlice, 'snapshot' | 'replace' | 'saveId' | 'notify'>): Promise<void> {
  const doc = detachRig(ctx.snapshot())
  await ctx.replace(doc, {fit: false, keep: true, id: ctx.saveId})
  ctx.notify('Rig removed. Shape editing is available again.')
}
// Fit the face directly for a game export without creating DNA files,
// locking the editor or replacing the user's existing animation rig.
export async function exportGame(
  ctx: RigUi &
    Pick<DocumentSlice, 's' | 'snapshot' | 'resolution'> &
    Pick<RuntimeSlice, 'runtime' | 'fitIdentity'> &
    Pick<StageSlice, 'stage' | 'draw'>,
  name: string,
  {
    expressions = true,
    clips = [],
    ...options
  }: Omit<GameGlbOptions, 'clips'> & {expressions?: boolean; clips?: readonly string[]},
): Promise<GameLevel[]> {
  if (ctx.s.engine !== 'epic') throw Error('Choose an editable character for game export.')
  const state = neutralState(ctx.snapshot()),
    step = progress(ctx),
    motions = await findClips(ctx.s, clips, ctx.runtime.root)
  try {
    const m = ctx.fitIdentity(false, state)
    const shapes = expressions
      ? await transientShapes((ctx.runtime.root as HeadedEngine).head, state.head, (i, n) =>
          step('Fitting expressions · ' + i + ' / ' + n),
        )
      : null
    ctx.stage.update(m, {...state.look, shade: 'studio'}, false)
    const {hair} = options
    return await withBakedHair(
      ctx,
      () =>
        gameGlbs(
          ctx.stage,
          name,
          ctx.resolution || 2048,
          {state, shapes, progress: step},
          {...options, clips: motions},
        ),
      hair === 'shell' || hair === 'none' ? hair : 'cards',
    )
  } finally {
    ctx.draw()
    ctx.repaint()
  }
}
export async function exportAnimation(
  ctx: RigUi &
    Pick<DocumentSlice, 's' | 'snapshot' | 'replace' | 'saveId' | 'notify' | 'resolution'> &
    Pick<RuntimeSlice, 'runtime' | 'fitIdentity' | 'library'> &
    Pick<StageSlice, 'stage' | 'draw'> &
    Pick<MotionSlice, 'motion'>,
  name: string,
  onGarments?: GlbOptions['onGarments'],
  /** Clips to write with the outfit. Without them the file follows the project's saved rig. */
  names?: readonly string[],
): Promise<Awaited<ReturnType<typeof glb>>> {
  const s = ctx.snapshot()
  if (names) {
    const state = neutralState(s),
      step = progress(ctx),
      clips = await findClips(s, names, ctx.runtime.root)
    try {
      const m = ctx.fitIdentity(false, state)
      ctx.stage.update(m, {...s.look, shade: 'studio'}, false)
      return await withBakedHair(ctx, () =>
        glb(ctx.stage, name, ctx.resolution || 2048, {state, clips, progress: step}, {onGarments}),
      )
    } finally {
      ctx.draw()
      ctx.repaint()
    }
  }
  if (!s.rig) throw Error('Build a rig in Pose → Rigging first.')
  await checkRig(s, getAsset)
  const state = neutralState(s),
    step = progress(ctx)
  await step('Reading the fitted rig…')
  const shapes = s.attachments.rigShapes ? decodeShapes(await getAsset(s.attachments.rigShapes.id)) : null
  const source = s.rig.options?.clip
  const motion = source?.id ? {clip: await loadClip(source.id), start: source.start, end: source.end} : null
  try {
    const m = ctx.fitIdentity(false, state)
    ctx.stage.update(m, {...s.look, shade: 'studio'}, false)
    return await withBakedHair(ctx, () =>
      glb(
        ctx.stage,
        name,
        ctx.resolution || 2048,
        {state, shapes, motion, multi: s.rig!.options?.multi, reel: s.rig!.options?.reel, progress: step},
        {onGarments},
      ),
    )
  } finally {
    ctx.draw()
    ctx.repaint()
  }
}

// Voice bakes target the fitted neutral head. A temporary export rig keeps
// the user's authored pose, rig settings and existing attachments intact.
export async function exportVoice(
  ctx: RigUi &
    Pick<DocumentSlice, 's' | 'snapshot' | 'replace' | 'saveId' | 'notify' | 'resolution'> &
    Pick<RuntimeSlice, 'runtime' | 'fitIdentity' | 'library'> &
    Pick<StageSlice, 'stage' | 'draw'> &
    Pick<MotionSlice, 'motion'>,
  name: string,
  clip: MotionClip,
): Promise<Awaited<ReturnType<typeof glb>>> {
  const state = neutralState(ctx.snapshot()),
    step = progress(ctx)
  const fps = clip.length <= 109 ? 50 : 30
  const speechBody = await loadRoutine('quiet'),
    voice = clip
  clip = {
    ...voice,
    body: true,
    planted: true,
    sampler() {
      const face = voice.sampler(),
        stand = speechBody.sampler()
      return t => ({...stand(t), raw: face(t).raw})
    },
  }
  try {
    const m = ctx.fitIdentity(false, state)
    ctx.stage.update(m, {...state.look, shade: 'studio'}, false)
    return await withBakedHair(ctx, () =>
      glb(ctx.stage, name, ctx.resolution || 2048, {state, motion: {clip, fps}, multi: true, progress: step}),
    )
  } finally {
    ctx.draw()
    ctx.repaint()
  }
}
