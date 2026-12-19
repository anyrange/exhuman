import {motionOutfit} from '../motion/preview-outfit.ts'
import {captureTake} from '../motion/take.ts'
import {fitKey, fullFitKey} from '../clothing/drape.ts'
import {
  garmentBackend,
  garmentDevice,
  garmentKey,
  rememberBackend,
  pulloverOptimizer,
  pulloverKey,
  rememberOptimizer,
  solvedOptimizer,
} from '../clothing/cloth-host.ts'
import {usesPulloverGrid} from '../clothing/definitions.ts'
import {attachCompanionWorker} from '../platform/companion.ts'
import {previewInput, previewOutfit} from '../motion/preview-input.ts'
import {motionSettings} from '../motion/preview-rest-settings.ts'
import {previewBodyKey, previewHairKey, loadLockClipChannels} from '../motion/preview-store.ts'
import {routines} from '../motion/routines.ts'
import {previewJobs} from '../motion/preview-jobs.ts'
import {openPreview, previewIndex} from '../motion/preview-cache.ts'
import {liveRoutine} from '../motion/preview-live.ts'
import {attr, div, span, h} from './ui.ts'
import type {EpicEngine} from '../types/engine.ts'
import type {EpicFrame} from '../types/frame.ts'
import type {
  DecodedFrame,
  PreviewClient,
  PreviewInfo,
  PreviewInput,
  PreviewMessage,
  PreviewStats,
} from '../types/B12.ts'
import type {
  BakedModelHost,
  GameClipReceipt,
  PreviewBakeHost,
  PreviewPlayer,
  PreviewRequestOptions,
  StudioWithAsset,
} from '../types/H1.ts'

// Only simulation inputs matter. Camera, viewport materials, lighting,
// hair visibility and other display-only changes can use the same bake.
function inputs(ctx: PreviewBakeHost, template: string): string {
  const {s, model} = ctx as PreviewBakeHost & BakedModelHost
  const {look} = s
  const outfit = previewOutfit(s, ctx.clothing.previewSnapshot())
  const custom = outfit.items.some(i => i.type === 'custom' || i.type === 'sunveil')
  const surface = fitKey(model.restPositions, ctx.runtime.root, {type: custom ? 'custom' : 'body'})
  const studio = ctx.stage.figure.studio as StudioWithAsset
  return JSON.stringify([
    template,
    s.pose,
    s.amount,
    s.angles,
    s.translations,
    s.poseOffsets,
    s.poseGround,
    model.raw,
    surface,
    model.head.scale,
    s.detail,
    s.custom,
    s.digits,
    s.correctives,
    s.dynamics,
    s.attachments.body?.id,
    s.layers,
    s.preset,
    s.targets,
    s.blend,
    s.bodyDelta,
    s.clean,
    look.hair === 'studio' && look.groom && !look.groom.pending
      ? [
          motionSettings(look.groom),
          studio.assetId,
          fullFitKey(model.head.anchor),
          look.groom.renderMode !== 'strands' && studio.locks?.key,
        ]
      : null,
    motionOutfit(outfit.items, template),
    outfit.cuff,
  ])
}

export function previewBake(
  ctx: PreviewBakeHost,
  swap: (player: PreviewPlayer) => void,
  failed: (error: unknown) => void,
  live = liveRoutine,
) {
  const matches = (stats: PreviewStats | null | undefined) =>
    (!stats?.backend || stats.backend === garmentBackend()) &&
    (!solvedOptimizer(stats) || solvedOptimizer(stats) === pulloverOptimizer())
  const jobs = previewJobs(
    options => {
      const worker = new Worker(new URL('../motion/preview-worker.ts', import.meta.url), {
        type: 'module',
        name: 'Dynamic preview',
      })
      attachCompanionWorker(worker, options)
      return worker
    },
    {canReuse: info => matches(info.stats)},
  )
  // Retain only the publication receipt when the preview is stopped.
  // A streamed take or a different actor can never supply the game loop.
  let receipt: GameClipReceipt | null | undefined
  async function gameHairClip() {
    const last = receipt
    if (!last) return null
    const {template, scope, key, clip} = last
    const valid = () =>
      last === receipt &&
      !ctx.pending &&
      !ctx.loading &&
      !pending &&
      ctx.motion.template === template &&
      ctx.s.hairHistoryId === scope &&
      ctx.stage.figure.studio?.locks?.key === clip.hairKey &&
      inputs(ctx, template) === key
    if (!valid()) return null
    // Recompute the worker's content digests as well as the quick edit key.
    // Reading the model this way does not refit the live hair or move playback.
    const {model, state} = previewInput(ctx, template, true) as unknown as PreviewInput
    const {rig} = ctx.stage.figure.studio!.locks!
    const input = {
      body: ctx.runtime.root,
      model,
      state,
      template,
      ...previewOutfit(ctx.s, ctx.clothing.previewSnapshot()),
      bodyVersion: clip.bodyVersion,
      bakeVersion: clip.bakeVersion,
      groom: {settings: ctx.s.look.groom, scale: model.head!.scale, lockKey: clip.hairKey, rig},
    } as unknown as PreviewInput
    const raw = await previewBodyKey(input, [routines[template], clip.fps, clip.stride, clip.keys])
    const body = pulloverKey(
      input.items.some(item => item.pattern) ? garmentKey(raw) : raw,
      input.items.some(item => usesPulloverGrid(item.type)),
    )
    if (body !== clip.key || (await previewHairKey(input, body)) !== clip.trackKey) return null
    const channels = await loadLockClipChannels(clip, (rig.frames.centers.length / 3) * 4)
    if (!channels || !valid()) return null
    return {...channels, clipName: routines[template].label, fps: clip.fps / clip.stride, loop: true}
  }
  let player: ReturnType<typeof openPreview> | null | undefined,
    active: PreviewClient | null | undefined,
    faceTimer: ReturnType<typeof setTimeout> | undefined,
    liveTemplate: string | null | undefined,
    generation = 0
  const identity = () => JSON.stringify([ctx.s.head, ctx.s.attachments.face?.id])
  function refreshFace(template: string): void {
    clearTimeout(faceTimer)
    if (!player || identity() === active!.face) return
    const update = () => {
      if (ctx.pending || ctx.loading) {
        faceTimer = setTimeout(update, 80)
        return
      }
      try {
        player!.updateFace(previewInput(ctx, template, true) as unknown as PreviewInput)
        active!.face = identity()
      } catch (e) {
        failed(e)
      }
    }
    faceTimer = setTimeout(update, 100)
  }
  let caption: string,
    connection: PreviewClient | null | undefined,
    fitWatch: AbortController | null | undefined,
    timer: ReturnType<typeof setTimeout> | undefined,
    overlay: HTMLElement | null | undefined,
    bar: HTMLProgressElement,
    label: HTMLElement,
    percent: HTMLElement,
    current: string | null | undefined,
    pending: string | null | undefined,
    activeStats: PreviewStats | null | undefined,
    handoff = false
  function progress(value: number, device?: string, saving?: boolean, coverage?: PreviewMessage['coverage']): void {
    if (!overlay) {
      // @ts-expect-error app/ui.ts (P2) is untyped: span's children have no default
      label = span()
      // @ts-expect-error app/ui.ts (P2) is untyped: span's children have no default
      percent = span()
      bar = attr(h('progress'), {max: 100, 'aria-label': 'Dynamic bake'})
      overlay = div('dynamic-progress', div('split', label, percent), bar)
      ctx.dom.host.parentElement!.append(overlay!)
    }
    if (value && label.textContent && bar.value === value && !device && !saving && !coverage) return
    const solver = device === 'both' || device === 'garment' ? garmentDevice() : null
    label.textContent = saving
      ? 'Saving motion'
      : device === 'hair'
        ? 'Settling hair'
        : device === 'sweater'
          ? 'Settling sweater · NeDO'
          : solver
            ? 'NeDO · ' + solver + (device === 'both' && solver !== 'CPU' ? ' + CPU' : '')
            : !value
              ? 'Preparing motion'
              : current
                ? 'Updating motion'
                : 'Baking motion'
    if (coverage?.fullTake) label.textContent = 'Baking ' + caption + ' · ' + coverage.done + ' / ' + coverage.total
    bar.value = value
    percent.textContent = value ? value + '%' : ''
  }
  function detach(cancel = false) {
    generation++
    clearTimeout(timer)
    clearTimeout(faceTimer)
    fitWatch?.abort()
    fitWatch = null
    connection?.release(cancel)
    connection = null
    pending = null
    handoff = false
    overlay?.remove()
    overlay = null
  }
  function request(
    template: string,
    {
      immediate = false,
      rebuild = false,
      direction = 1,
      bodyOnly = false,
      fullTake = false,
      take,
      automatic = false,
    }: PreviewRequestOptions = {},
  ): void {
    const timeline = template === 'Sitting' || !!take
    caption = take?.label ?? template
    const {keys, override, ring, probe} = take ? ctx.dynamics.tools() : {}
    const controls = take ? {keys, override, ring, probe} : undefined
    const settings = take ? ctx.dynamics.settings() : undefined
    const keyForView = () =>
      inputs(ctx, template) +
      (timeline
        ? JSON.stringify([
            settings,
            controls,
            take?.id,
            take?.body,
            take?.face,
            take?.clip.planted,
            ctx.dynamics.enabled,
            bodyOnly,
            fullTake,
            identity(),
          ])
        : '')
    const key = keyForView()
    // Keep even a paused or rebuilding player and its future stream layouts
    // on the latest appearance while their physical inputs are unchanged.
    const reuse = !rebuild && key === current && matches(activeStats)
    if (reuse) player!.updateOutfit(previewOutfit(ctx.s, ctx.clothing.previewSnapshot()).items)
    if (!rebuild && key === pending) return
    detach()
    if (reuse) return refreshFace(template)
    pending = key
    const token = generation
    const start = async () => {
      if (token !== generation) return
      if (ctx.pending || ctx.loading) {
        timer = setTimeout(start, 150)
        return
      }
      const fail = (error: unknown) => {
        if (token !== generation) return
        detach()
        failed(error)
      }
      try {
        let info: (PreviewMessage & PreviewInfo) | undefined,
          index: number,
          starting = false,
          client: PreviewClient | null = null
        // Real progress is a cache miss. Disk hits and parked decoders go
        // straight to their final first frame without flashing a live pose.
        // A manual rebuild of the same loop can keep its exact player.
        async function startLive() {
          // Clothing picks the decoded, posed surface. Keep the fitting pose
          // during a cache miss instead of solving the full outfit twice.
          if (
            token !== generation ||
            timeline ||
            ctx.motion.clothing ||
            starting ||
            info ||
            key === current ||
            liveTemplate === template
          )
            return
          starting = true
          try {
            const result = await live(ctx, template)
            if (token !== generation || connection !== client || info) return
            if (ctx.loading || ctx.pending || keyForView() !== key) {
              starting = false
              return
            }
            swap(result)
            liveTemplate = template
            player = active = current = activeStats = null
          } catch (error) {
            // The exact worker is independent of this temporary player.
            if (token === generation) console.warn('Live routine unavailable', error)
          }
        }
        const restart = () =>
          request(template, {immediate: true, rebuild, direction, bodyOnly, fullTake, take, automatic})
        if (keyForView() !== key) return restart()
        // A worker may still be fitting the hidden hairstyle. A quick
        // A → B → A edit is a different request even if its key matches.
        const {hair, groom} = ctx.s.look
        if (hair === 'studio' && groom && !groom.pending && groom.renderMode !== 'strands') {
          const {studio} = ctx.stage.figure
          const preparing = studio!.prepareMotion(
            ctx.model as Parameters<NonNullable<typeof studio>['prepareMotion']>[0],
            groom,
          )
          if (preparing) {
            progress(0)
            label.textContent = 'Preparing hair'
            // Freshly cut hair can still be assembling its locks. Begin
            // the routine on a confirmed generation miss too. A disk
            // restore can take its direct path to the final decoder.
            const watch = (fitWatch = new AbortController())
            if (!timeline)
              studio!.watchLocks?.((status: {generating?: boolean}) => {
                if (status.generating) startLive()
              }, watch.signal)
            try {
              await preparing
            } catch (error) {
              if (token !== generation) return
              if ((error as Error).name !== 'AbortError') throw error
              timer = setTimeout(start, 150)
              return
            } finally {
              watch.abort()
              if (fitWatch === watch) fitWatch = null
            }
            if (token !== generation) return
            if (ctx.pending || ctx.loading) {
              timer = setTimeout(start, 150)
              return
            }
            if (keyForView() !== key) return restart()
          }
        }
        client = connection = jobs.acquire(
          key,
          () => {
            const input = previewInput(ctx, template) as unknown as PreviewInput
            input.rebuild = rebuild
            if (!timeline && input.items.some(item => item.pattern)) input.garmentBackend = garmentBackend()
            if (!timeline && input.items.some(item => usesPulloverGrid(item.type)))
              input.pulloverOptimizer = pulloverOptimizer()
            if (timeline) {
              input.fullTake = fullTake
              input.startTime = ctx.motion.time
              input.direction = direction || 1
              if (take) {
                input.state.dynamics = settings
                input.state.controls = controls
                input.take = captureTake(ctx, take.clip, take)
              } else input.state.sittingBodyOnly = bodyOnly
            }
            return {input, face: identity()}
          },
          rebuild,
          {interactive: !automatic},
        )
        if (client.queued) {
          progress(0)
          label.textContent = 'Motion queued'
          startLive()
        } else if (immediate && !client.ready) progress(0)
        client.onerror = fail
        client.onmessage = ({data}) => {
          if (connection !== client) return
          try {
            if (data.uncached) {
              ctx.notify(
                timeline
                  ? 'Not enough local cache space. Baking in sections.'
                  : 'Local storage unavailable. Motion will play for this session only.',
              )
              return
            }
            if (data.progress != null) {
              progress(data.progress, data.device, data.saving, data.coverage)
              startLive()
              return
            }
            if (data.ready) {
              info = data as PreviewMessage & PreviewInfo
              if (!info.restored) rememberBackend(info.stats?.backend)
              if (!info.restored) rememberOptimizer(solvedOptimizer(info.stats))
              if (!timeline && client.face !== identity()) {
                client.postMessage({face: previewInput(ctx, template, true)})
                client.face = identity()
              }
              index = previewIndex(info, ctx.motion.time)
              handoff = !timeline && !!liveTemplate
              client.postMessage({index, direction: direction || 1})
              return
            }
            // A decoder may still be returning the previous view's
            // look-ahead frame, or buffering a seek into another page.
            if (!info || data.index !== index) return
            // Rebind the latest appearance only to a matching physical bake.
            if (keyForView() !== key) return restart()
            // A scrub can land while the first exact frame is in flight.
            if (handoff && index !== previewIndex(info, ctx.motion.time)) {
              index = previewIndex(info, ctx.motion.time)
              client.postMessage({index, buffer: data.buffer}, [data.buffer!])
              return
            }
            const {items} = previewOutfit(ctx.s, ctx.clothing.previewSnapshot())
            const result = openPreview(
              ctx.runtime.root as EpicEngine,
              ctx.model as EpicFrame,
              items,
              client,
              info,
              data as DecodedFrame,
              ctx.stage.figure.studio?.prepareOrder,
            )
            connection = null
            detach()
            activeStats = info.stats && {...info.stats, cached: info.restored || info.stats.cached}
            current = key
            active = client
            player = result
            liveTemplate = null
            try {
              swap(result)
            } catch (error) {
              result.dispose()
              player = active = current = activeStats = null
              failed(error)
              return
            }
            if (!timeline)
              receipt = info.gameClip ? {template, key, scope: ctx.s.hairHistoryId, clip: info.gameClip} : null
            refreshFace(template)
          } catch (e) {
            fail(e)
          }
        }
      } catch (e) {
        fail(e)
      }
    }
    if (immediate) start()
    else timer = setTimeout(start, 650)
  }
  return {
    request,
    gameHairClip,
    stop(cancel = false) {
      detach(cancel)
      player = active = current = activeStats = liveTemplate = null
    },
    get handoff() {
      return handoff
    },
    get stats() {
      return activeStats
    },
    get pending() {
      return !!pending
    },
  }
}
