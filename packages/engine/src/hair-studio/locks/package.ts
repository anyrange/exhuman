import type {DocumentSlice, MotionSlice, StageSlice} from '../../types/context.ts'
import type {LockBake, PackageHairOptions, PackagedHairResult} from '../../types/hair-locks.ts'

// Keep the source arrays attached. Artists can orbit the head while the
// packer reduces the meshes, binds joints and compresses the ZIP.
export async function packageHair(
  ctx: Pick<DocumentSlice, 's'> & Pick<StageSlice, 'stage'> & Partial<Pick<MotionSlice, 'motion'>>,
  name: string,
  onProgress?: (message: string) => void,
  signal?: AbortSignal,
  {target = 'mobile', animation = 'auto'}: PackageHairOptions = {},
): Promise<PackagedHairResult> {
  if (!['mobile', 'portable', 'console'].includes(target) || !['dynamic', 'auto', 'shake'].includes(animation))
    throw Error('Choose a game target and animation.')
  const studio = ctx.stage.figure.studio!
  const source = studio.view!
  const look = {assetId: studio.assetId, groom: structuredClone(ctx.s.look.groom), hairColor: ctx.s.look.hairColor}
  const bake = await studio.ensureLocks()
  signal?.throwIfAborted()
  const clip = animation === 'shake' ? null : await ctx.motion?.gameHairClip?.()
  signal?.throwIfAborted()
  if (!clip && animation === 'dynamic')
    throw Error('Play Body → Dynamic until the bake finishes for this hairstyle and outfit, then export again.')
  if (studio.view !== source || bake !== studio.locks)
    throw Error('The hair changed during export. Try again with the new fit.')
  const {out, ids, inner} = source.fibers
  const fibers = {out, ids, inner, wispStart: studio.base?.wispStart}
  const fields = clip
    ? target === 'console'
      ? {scalp: studio.scalp!.data}
      : null
    : {scalp: studio.scalp!.data, contact: studio.contact!.data, colliders: studio.colliders}
  const worker = new Worker(new URL('./package-worker.ts', import.meta.url), {type: 'module', name: 'Game hair export'})
  let abort: (() => void) | undefined
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal!.reason)
      signal?.addEventListener('abort', abort, {once: true})
      worker.onerror = e => reject(Error(e.message || 'Game hair exporter failed'))
      worker.onmessageerror = () => reject(Error('Could not read the game hair package'))
      worker.onmessage = ({
        data,
      }: MessageEvent<{error?: string; message?: string; bytes?: Uint8Array; clipName?: string}>) => {
        if (data.error) reject(Error(data.error))
        else if (data.message) onProgress?.(data.message)
        else if (data.bytes?.length) resolve(data as PackagedHairResult)
        else reject(Error('Empty game hair package'))
      }
      // Mobile hair has no portrait strands, which are all that reads these two.
      const {bindings: _bindings, exposure: _exposure, ...lean} = bake as LockBake
      worker.postMessage({bake: target === 'mobile' ? lean : bake, fibers, look, name, clip, fields, target})
    })
  } finally {
    worker.terminate()
    signal?.removeEventListener('abort', abort!)
  }
}
