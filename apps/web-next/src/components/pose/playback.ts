import type {ClipState} from '@exhuman/contracts'
import type {ActivityEntry, Source} from '~/state/eventLog'

export interface Playback extends ClipState {
  /** Who put the clip up, when this page saw it happen. */
  readonly by: {readonly source: Source; readonly client: string | null} | undefined
}

// Newest entry first. A clip can be older than this page, and then nobody is named.
export const playbackOf = (
  clip: ClipState | null,
  activity: ReadonlyArray<ActivityEntry>,
  session: string,
): Playback | undefined => {
  if (clip === null) return undefined
  const entry = activity.find(({session: at, command, ok}) => at === session && ok && command.startsWith('animation.'))
  return {...clip, by: entry?.command === 'animation.play' ? {source: entry.source, client: entry.client} : undefined}
}
