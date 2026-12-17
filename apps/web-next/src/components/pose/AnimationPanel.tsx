import { Play, Square } from "lucide-react";
import { useState } from "react";
import { SourceMark } from "~/components/common/SourceMark";
import { call, useSend } from "~/components/inspector/calls";
import { useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { Hint, ProblemText } from "~/components/inspector/Feedback";
import { SelectRow } from "~/components/inspector/SelectRow";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { Button } from "~/components/ui/button";
import type { Playback } from "./playback";

const FALLBACK_SECONDS = 10;
const START = { value: 0 };

export const playbackLine = (playback: Playback) =>
  playback.playing
    ? `${playback.clip} playing from ${playback.time.toFixed(2)} s`
    : `${playback.clip} held at ${playback.time.toFixed(2)} s`;

export function AnimationPanel({ playback }: { readonly playback: Playback | undefined }) {
  const clips = useCatalog("clips");
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const send = useSend("animation:time");
  const play = useAction("animation:play");
  const stop = useAction("animation:stop");
  const clip = playback?.clip ?? picked ?? clips.rows[0]?.id;
  const seconds = clips.rows.find((entry) => entry.id === clip)?.seconds ?? FALLBACK_SECONDS;
  const time = Math.min(playback?.time ?? 0, seconds);
  const problem = play.problem ?? stop.problem;
  const off = clip === undefined || problem?.unavailable === true;
  const missing = clip === undefined && !clips.loading && clips.failure === undefined;

  return (
    <ControlGroup
      title="Animation"
      meta={playback !== undefined ? playbackLine(playback) : "no clip"}
    >
      <Hint>
        {missing
          ? "No animation clips are installed on this machine."
          : "Holds a clip frame for renders. It is not saved with the character or in the history."}
      </Hint>
      <CatalogNotice catalog={clips} what="clips" />
      <SelectRow
        id="animation.clip"
        label="Clip"
        options={clips.rows.map((entry) => ({ id: entry.id, label: entry.id }))}
        value={clip ?? null}
        placeholder="No clips"
        disabled={off}
        onSelect={(next) => {
          setPicked(next);
          if (playback !== undefined)
            void play.run(call("animation.play", { clip: next, play: playback.playing }));
        }}
      />
      <ValueRow
        key={clip}
        id="animation.time"
        label="Time"
        value={time}
        min={0}
        max={seconds}
        step={0.05}
        unit="s"
        rest={START}
        disabled={off}
        send={(value, coalesce) =>
          send(call("animation.play", { clip: clip ?? "Idle", time: value }), coalesce)
        }
      />
      <div className="flex min-h-6 items-center gap-1.5 pt-1" data-animation>
        <Button
          size="sm"
          variant="outline"
          disabled={off || play.pending !== undefined}
          onClick={() => {
            if (clip !== undefined)
              void play.run(call("animation.play", { clip, time, play: true }));
          }}
        >
          <Play data-icon="inline-start" />
          Play
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={off || playback === undefined || stop.pending !== undefined}
          onClick={() => void stop.run(call("animation.stop", {}))}
        >
          <Square data-icon="inline-start" />
          Stop
        </Button>
        {playback !== undefined ? (
          <p
            className="ml-auto flex items-center gap-2 text-2xs text-muted-foreground"
            role="status"
          >
            <SourceMark source={playback.source} client={playback.client} />
            {playback.playing ? "started this clip" : "put this frame up"}
          </p>
        ) : null}
      </div>
      <ProblemText problem={problem} />
    </ControlGroup>
  );
}
