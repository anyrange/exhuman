import { Play, Square } from "lucide-react";
import { useState } from "react";
import { SourceMark } from "~/components/common/SourceMark";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useCommand } from "~/hooks/useCommand";
import type { CatalogEntry } from "./parts/catalog";
import { ProblemText } from "./parts/Feedback";
import { FoldGroup } from "./parts/FoldGroup";
import { useSectionSync } from "./parts/sync";
import { useEdit } from "./parts/useEdit";
import { ValueRow } from "./parts/ValueRow";
import type { Playback } from "./playback";

const FALLBACK_SECONDS = 10;

export const playbackLine = (playback: Playback) =>
  playback.playing
    ? `${playback.clip} playing from ${playback.time.toFixed(2)} s`
    : `${playback.clip} held at ${playback.time.toFixed(2)} s`;

export function AnimationPanel({
  clips,
  playback,
}: {
  readonly clips: ReadonlyArray<CatalogEntry>;
  readonly playback: Playback | undefined;
}) {
  const { session } = useSectionSync();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const { invoke } = useCommand("animation:time");
  const play = useEdit("animation:play");
  const stop = useEdit("animation:stop");
  const clip = playback?.clip ?? picked ?? clips[0]?.id;
  const seconds = clips.find((entry) => entry.id === clip)?.seconds ?? FALLBACK_SECONDS;
  const time = Math.min(playback?.time ?? 0, seconds);
  const problem = play.problem ?? stop.problem;
  const off = clip === undefined || problem?.unavailable === true;

  return (
    <FoldGroup
      title="Animation"
      meta={playback !== undefined ? playbackLine(playback) : "no clip"}
      defaultOpen
    >
      <div className="flex flex-col gap-2" data-animation>
        <p className="text-2xs leading-snug text-muted-foreground">
          {clip === undefined
            ? "No animation clips are installed on this machine."
            : "Holds a clip frame for renders. It is not saved with the character or in the history."}
        </p>
        <div className="flex items-center gap-1.5">
          <Select
            value={clip ?? null}
            disabled={off}
            onValueChange={(next) => {
              if (next === null) return;
              setPicked(next);
              if (playback !== undefined)
                void play.run("animation.play", { clip: next, play: playback.playing });
            }}
          >
            <SelectTrigger size="sm" aria-label="Clip" className="min-w-0 flex-1">
              <SelectValue placeholder="No clips" />
            </SelectTrigger>
            <SelectContent>
              {clips.map((entry) => (
                <SelectItem key={entry.id} value={entry.id}>
                  {entry.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            disabled={off || play.pending !== undefined}
            onClick={() => {
              if (clip !== undefined) void play.run("animation.play", { clip, time, play: true });
            }}
          >
            <Play data-icon="inline-start" />
            Play
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={off || playback === undefined || stop.pending !== undefined}
            onClick={() => void stop.run("animation.stop", {})}
          >
            <Square data-icon="inline-start" />
            Stop
          </Button>
        </div>
        <ProblemText problem={problem} />
        <ValueRow
          key={clip}
          id="animation-time"
          label="Time"
          value={time}
          min={0}
          max={seconds}
          step={0.05}
          unit="s"
          defaultValue={0}
          disabled={off}
          touchedSeq={undefined}
          send={(value) =>
            invoke(
              "animation.play",
              { clip: clip ?? "Idle", time: value },
              { session, quiet: true },
            )
          }
        />
        {playback !== undefined ? (
          <p className="flex items-center gap-2 text-2xs text-muted-foreground" role="status">
            <SourceMark source={playback.source} client={playback.client} />
            {playback.playing ? "started this clip" : "put this frame up"}
          </p>
        ) : null}
      </div>
    </FoldGroup>
  );
}
