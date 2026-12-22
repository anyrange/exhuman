import {gamePackage} from './game.ts'
import {gameShake} from './game-clip.ts'
import type {LockPackageRequest} from '../../types/workers.ts'
import type {ExportFibers, ExportHairLook, GameClipInput, GameHairFields, LockBake} from '../../types/hair-locks.ts'

async function pack({bake, fibers, look, name, clip, fields, target}: LockPackageRequest): Promise<void> {
  const progress = (message: string) => self.postMessage({message})
  const options: GameClipInput =
    (clip as GameClipInput | null | undefined) ??
    gameShake((bake as LockBake).rig, (look as ExportHairLook).groom, fields as GameHairFields, value =>
      progress('Simulating shake · ' + Math.round(value * 100) + '%'),
    )
  progress('Building game meshes and textures')
  if (target === 'console') {
    options.player = (await import('../../../shipped/portrait-player.js?raw')).default
    options.playerLicense = (await import('../../../../../LICENSE?raw')).default
  }
  const bytes = await gamePackage(bake as LockBake, fibers as ExportFibers, look as ExportHairLook, name, {
    ...options,
    target,
    progress,
    scalp: (fields as GameHairFields | null | undefined)?.scalp,
  })
  self.postMessage({bytes, clipName: options.clipName}, [bytes.buffer])
}
self.onmessage = ({data}: MessageEvent<LockPackageRequest>) =>
  pack(data).catch(e => self.postMessage({error: (e as Error).message || 'Could not package game hair'}))
