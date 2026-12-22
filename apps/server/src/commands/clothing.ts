// clothing.list: the page's garment list, with truthful fit states and the ranges of the fit keys.
import {FIT_RANGES} from '@exhuman/contracts'
import type {Handlers} from './handler.ts'

const SETTLING_UNAVAILABLE = 'Settling unavailable'

/**
 * Translate the engine's NeDO rest-fit status into a truthful clothing.list `fit` value.
 * In the engine panel, `restStatus()` sits inside a NeDO-labelled box where `'Fit unavailable'`
 * and `'Companion'` mean optional automatic cloth settling could not run (authored garment fit and
 * `clothing.fit` still work). Hidden garments are skipped by the engine's rest queue, so any
 * pending or unavailable settling state on them is stale.
 */
export function normalizeFitStatus(fit: string | null | undefined, visible: boolean): string | null {
  if (!fit) return null
  if (fit === 'Fit unavailable' || fit === 'Companion' || fit === SETTLING_UNAVAILABLE) {
    return visible ? SETTLING_UNAVAILABLE : null
  }
  if (!visible && (fit === 'Waiting' || fit === 'Settling…')) return null
  return fit
}

export const clothingHandlers: Handlers = {
  async 'clothing.list'(env, input) {
    const out = (await env.engine(input)) as {
      shown: boolean
      items: Array<{visible: boolean; fit: string | null; [key: string]: unknown}>
    }
    const items = out.items.map(item => ({
      ...item,
      fit: normalizeFitStatus(item.fit, out.shown && item.visible),
    }))
    return input.regions ? {shown: out.shown, items, fitRanges: FIT_RANGES} : {shown: out.shown, items}
  },
}
