import {companionBackend, companionEnabled} from '../platform/companion.ts'
import {web} from '../platform/host.ts'
import type {SolveStats, StorageGlobal} from '../types/wardrobe.ts'
import type {GarmentItem} from '../types/state.ts'

export const garmentURL = '/api/clothing/nedo/garment'
export const supportedBackend = (backend: unknown): backend is string =>
  backend === 'metal' || backend === 'cuda' || backend === 'cpu'
export const canAutoFit = (item: Pick<GarmentItem, 'pattern'>) =>
  !web || companionEnabled(item.pattern ? 'garment' : 'cloth')

// Reading a cached solve must never start a device probe. Web pairing
// supplies a last-known backend to both realms. The local Vite service
// reports it on the solve itself, so pass that hint to new workers too.
const pref = 'humanoit.dev.garmentBackend'
let localBackend: string | null | undefined
export function garmentBackend() {
  if (web) return companionBackend('garment')
  if (localBackend === undefined) {
    localBackend = null
    try {
      const saved = (globalThis as StorageGlobal).localStorage?.getItem(pref)
      if (supportedBackend(saved)) localBackend = saved
    } catch {}
  }
  return localBackend
}

export function rememberBackend(backend: unknown) {
  if (web || !supportedBackend(backend) || backend === localBackend) return
  localBackend = backend
  try {
    ;(globalThis as StorageGlobal).localStorage?.setItem(pref, backend)
  } catch {}
}

export function garmentKey(key: string | undefined, backend: string | null | undefined = garmentBackend()) {
  if (key && supportedBackend(backend)) return key + '/' + backend
}

export function garmentDevice() {
  const backend = garmentBackend()
  return backend === 'metal'
    ? 'Apple Metal'
    : backend === 'cuda'
      ? 'NVIDIA CUDA'
      : backend === 'cpu'
        ? 'CPU'
        : 'Automatic'
}

// The pullover optimizer and pattern solver have separate self-tests. A Mac
// may have a working pattern interpreter and only a CPU tailored runtime.
const optimizerPref = 'humanoit.dev.pulloverOptimizer'
let optimizer: string | null | undefined
export function pulloverOptimizer() {
  if (web) return companionBackend('cloth')
  if (optimizer === undefined) {
    optimizer = null
    try {
      rememberOptimizer((globalThis as StorageGlobal).localStorage?.getItem(optimizerPref))
    } catch {}
  }
  return optimizer
}
export function rememberOptimizer(device: string | null | undefined) {
  if (web || device === optimizer || !['metal', 'cpu'].includes(device!)) return
  optimizer = device
  try {
    ;(globalThis as StorageGlobal).localStorage?.setItem(optimizerPref, device!)
  } catch {}
}
export function pulloverKey(
  key: string | undefined,
  enabled: boolean,
  device: string | null | undefined = pulloverOptimizer(),
) {
  if (!enabled) return key
  if (key && ['metal', 'cpu'].includes(device!)) return key + '/pullover-' + device
}
export function solvedOptimizer(stats: SolveStats | null | undefined) {
  return stats?.knit?.find(s => s.optimizer)?.optimizer
}
