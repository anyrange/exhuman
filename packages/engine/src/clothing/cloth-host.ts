// @ts-nocheck -- phase-1 untyped; remove when typed (batch B24)
import {companionBackend, companionEnabled} from '../platform/companion.ts'
import {web} from '../platform/host.ts'

export const garmentURL = '/api/clothing/nedo/garment'
export const supportedBackend = backend => backend === 'metal' || backend === 'cuda' || backend === 'cpu'
export const canAutoFit = item => !web || companionEnabled(item.pattern ? 'garment' : 'cloth')

// Reading a cached solve must never start a device probe. Web pairing
// supplies a last-known backend to both realms. The local Vite service
// reports it on the solve itself, so pass that hint to new workers too.
const pref = 'humanoit.dev.garmentBackend'
let localBackend
export function garmentBackend() {
  if (web) return companionBackend('garment')
  if (localBackend === undefined) {
    localBackend = null
    try {
      const saved = globalThis.localStorage?.getItem(pref)
      if (supportedBackend(saved)) localBackend = saved
    } catch {}
  }
  return localBackend
}

export function rememberBackend(backend) {
  if (web || !supportedBackend(backend) || backend === localBackend) return
  localBackend = backend
  try {
    globalThis.localStorage?.setItem(pref, backend)
  } catch {}
}

export function garmentKey(key, backend = garmentBackend()) {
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
let optimizer
export function pulloverOptimizer() {
  if (web) return companionBackend('cloth')
  if (optimizer === undefined) {
    optimizer = null
    try {
      rememberOptimizer(globalThis.localStorage?.getItem(optimizerPref))
    } catch {}
  }
  return optimizer
}
export function rememberOptimizer(device) {
  if (web || device === optimizer || !['metal', 'cpu'].includes(device)) return
  optimizer = device
  try {
    globalThis.localStorage?.setItem(optimizerPref, device)
  } catch {}
}
export function pulloverKey(key, enabled, device = pulloverOptimizer()) {
  if (!enabled) return key
  if (key && ['metal', 'cpu'].includes(device)) return key + '/pullover-' + device
}
export function solvedOptimizer(stats) {
  return stats?.knit?.find(s => s.optimizer)?.optimizer
}
