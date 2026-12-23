import {fullFitKey} from './drape.ts'
import type {SavedDrape} from '../types/wardrobe.ts'

export const samePose = (a: ArrayLike<number> | null | undefined, b: readonly number[] | Float32Array) =>
  a?.length === b.length && b.every((x, i) => Math.abs(x - a[i]) < 1e-5)

/**
 * Whether the settled drape of a garment still belongs to what is on screen. A drape settled on another
 * body or in another pose keeps following, as long as the cut has the same vertices. A pullover is
 * `recut` for each body: its key changes with the cut, and its vertices stay.
 */
export function restFit({recut = false} = {}) {
  let state: 'settled' | 'outdated' | null = null
  return {
    choose(
      saved: SavedDrape | null | undefined,
      key: string,
      rotations: Float32Array | number[],
      size?: number | null,
      rest?: ArrayLike<number>,
    ): SavedDrape | null {
      // The middle word of a drape key identifies the cut topology.
      if (
        !saved ||
        (saved.key.slice(8, 16) !== key.slice(8, 16) && !(recut && size != null)) ||
        saved.rotations.length !== rotations.length ||
        (size != null && saved.offsets.length !== (size / 3) * 8)
      ) {
        state = null
        return null
      }
      // Old projects hashed the entire portrait into the first word.
      const same = saved.key === key || (!!rest && saved.key === fullFitKey(rest) + key.slice(8))
      state = same && samePose(saved.rotations, rotations) ? 'settled' : 'outdated'
      return saved
    },
    get state() {
      return state
    },
  }
}
