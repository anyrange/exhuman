import { animationPlay } from "@exhuman/contracts";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { ActivityEntry, Source } from "~/state/eventLog";

export interface Playback {
  readonly clip: string;
  readonly time: number;
  readonly playing: boolean;
  readonly source: Source;
  readonly client: string | null;
}

// The editor rebuilds the figure for these, which ends any clip.
const REBUILDS = new Set([
  "session.open",
  "session.reset",
  "snapshot.restore",
  "undo",
  "redo",
  "animation.stop",
]);

const decodePlay = Schema.decodeUnknownResult(animationPlay.input);

const setsPose = (input: unknown) =>
  typeof input === "object" && input !== null && "pose" in input && input.pose !== undefined;

// Playback is view state: no read command or state path reports it, so the
// event log is the only source. Newest entry first.
export const playbackOf = (
  activity: ReadonlyArray<ActivityEntry>,
  session: string,
): Playback | undefined => {
  for (const entry of activity) {
    if (entry.session !== session || !entry.ok) continue;
    if (REBUILDS.has(entry.command)) return undefined;
    if (entry.command === "pose.set" && setsPose(entry.input)) return undefined;
    if (entry.command !== "animation.play") continue;
    const input = decodePlay(entry.input ?? {});
    if (Result.isFailure(input)) return undefined;
    const { clip, time, play } = input.success;
    return { clip, time, playing: play, source: entry.source, client: entry.client };
  }
  return undefined;
};
