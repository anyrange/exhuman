import { useAtomValue } from "@effect/atom-react";
import { FOOT_CONTROLS, FOOT_PRESETS, HAND_CONTROLS, HAND_PRESETS } from "@exhuman/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Result from "effect/Result";
import { Eraser, Square } from "lucide-react";
import { GenericSection } from "~/components/sections/GenericSection";
import { Button } from "~/components/ui/button";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import { eventLogAtom } from "~/state/events";
import { AnimationPanel, playbackLine } from "./AnimationPanel";
import { DigitsPanel } from "./DigitsPanel";
import { jointLabel, JointPanel } from "./JointPanel";
import { entriesOf, humanize, labelOf, useCatalog, type CatalogEntry } from "./parts/catalog";
import { ChoiceGrid } from "./parts/ChoiceGrid";
import { OutsideBanner, ProblemText, Touched } from "./parts/Feedback";
import { SectionFrame } from "./parts/SectionFrame";
import { SwitchRow } from "./parts/SwitchRow";
import { useSectionSync } from "./parts/sync";
import { useEdit } from "./parts/useEdit";
import { useOutside } from "./parts/useOutside";
import { ValueRow } from "./parts/ValueRow";
import { playbackOf, type Playback } from "./playback";
import { PoseFigure } from "./PoseFigure";
import {
  adjustedJoints,
  decodePoseState,
  hasAdjustments,
  POSE_STATE_DEPTH,
  type PoseState,
} from "./state";

const poseFigure = (id: string) => <PoseFigure pose={id} />;

const DIGITS = [...HAND_CONTROLS, ...FOOT_CONTROLS];

export const changedNames = (changed: ReadonlyArray<string>) => {
  const names = changed.flatMap((path) => {
    const [top = "", second, third] = path.split(".");
    switch (top) {
      case "pose":
        return ["the pose"];
      case "amount":
        return ["Strength"];
      case "correctives":
        return ["Corrective shapes"];
      case "angles":
      case "translations":
        return [second === undefined ? "joints" : jointLabel(second)];
      case "digits": {
        const key = second === "left" || second === "right" ? third : second;
        const control = DIGITS.find((entry) => entry.key === key);
        if (control === undefined) return [];
        return [`${control.group} ${control.label.toLowerCase()}`];
      }
      default:
        return [];
    }
  });
  return names.length === 0 && changed.some((path) => path.startsWith("digits"))
    ? ["hands or feet"]
    : [...new Set(names)];
};

function ClipNotice({ playback }: { readonly playback: Playback }) {
  const stop = useEdit("animation:notice");
  return (
    <div className="flex flex-col gap-1 border-b bg-muted/60 px-3 py-1.5">
      <div className="flex items-center gap-2 text-2xs">
        <span className="min-w-0 flex-1 leading-snug">
          {playbackLine(playback)}. Pose edits are saved but show after you stop the clip.
        </span>
        <Button
          size="xs"
          variant="outline"
          disabled={stop.pending !== undefined}
          onClick={() => void stop.run("animation.stop", {})}
        >
          <Square data-icon="inline-start" />
          Stop clip
        </Button>
      </div>
      <ProblemText problem={stop.problem} />
    </div>
  );
}

function BodyPose({
  state,
  poses,
  touchedSeq,
}: {
  readonly state: PoseState;
  readonly poses: ReadonlyArray<CatalogEntry>;
  readonly touchedSeq: (...prefixes: ReadonlyArray<string>) => number | undefined;
}) {
  const { session } = useSectionSync();
  const choose = useEdit("pose:choose");
  const correctives = useEdit("pose:correctives");
  const { invoke } = useCommand("pose:amount");
  const known = poses.some((pose) => pose.id === state.pose);
  return (
    <PanelGroup title="Body pose" meta={known ? undefined : `${state.pose}, not in the list`}>
      <div className="relative" data-control="pose">
        <Touched seq={touchedSeq("pose")} />
        <div className="relative">
          <ChoiceGrid
            label="Pose"
            columns={4}
            value={state.pose}
            pending={choose.pending}
            disabled={choose.problem?.unavailable === true}
            choices={poses.map((pose) => ({ id: pose.id, label: labelOf(pose) }))}
            picture={poseFigure}
            onSelect={(pose) => void choose.run("pose.set", { pose }, pose)}
          />
        </div>
      </div>
      <ProblemText problem={choose.problem} />
      <div className="mt-2 flex flex-col">
        <ValueRow
          id="pose-amount"
          label="Strength"
          name="Pose strength"
          value={state.amount}
          min={0}
          max={100}
          step={1}
          unit="%"
          defaultValue={100}
          touchedSeq={touchedSeq("amount")}
          send={(amount, gesture) =>
            invoke(
              "pose.set",
              { amount },
              {
                session,
                quiet: true,
                ...(gesture !== undefined ? { coalesce: `pose.amount.${gesture}` } : {}),
              },
            )
          }
        />
        <SwitchRow
          id="pose-correctives"
          label="Corrective shapes"
          hint="Fixes skin folds at bent joints."
          checked={state.correctives}
          disabled={correctives.pending !== undefined}
          touchedSeq={touchedSeq("correctives")}
          problem={correctives.problem}
          onChange={(next) => void correctives.run("pose.set", { correctives: next })}
        />
      </div>
    </PanelGroup>
  );
}

export function PoseSection({ session }: { readonly session: string }) {
  const read = useQuery("state.get", { depth: POSE_STATE_DEPTH }, session);
  const poses = useCatalog("poses", session);
  const clips = useCatalog("clips", session);
  const hands = useCatalog("handPresets", session);
  const feet = useCatalog("footPresets", session);
  const playback = playbackOf(useAtomValue(eventLogAtom).activity, session);
  const outside = useOutside(session, "pose");
  const clear = useCommand("pose:clear");
  const decoded = AsyncResult.isSuccess(read)
    ? decodePoseState(read.value.output.value)
    : undefined;
  const state = decoded !== undefined && Result.isSuccess(decoded) ? decoded.success : undefined;

  if (decoded !== undefined && Result.isFailure(decoded)) {
    return (
      <GenericSection
        sectionId="pose"
        session={session}
        notice={`state.get returned a pose this panel cannot read: ${decoded.failure}`}
      />
    );
  }

  const adjusted = state === undefined ? 0 : adjustedJoints(state).length;
  const current = entriesOf(poses).find((pose) => pose.id === state?.pose);
  return (
    <SectionFrame
      sectionId="pose"
      title="Pose"
      session={session}
      synced={!AsyncResult.isWaiting(read)}
      reads={[read, poses, clips, hands, feet]}
      meta={
        state !== undefined
          ? `${current !== undefined ? labelOf(current) : humanize(state.pose)}${state.amount === 100 ? "" : ` at ${Math.round(state.amount)}%`}${adjusted > 0 ? `, ${adjusted} joint${adjusted === 1 ? "" : "s"} adjusted` : ""}`
          : undefined
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          disabled={state === undefined || !hasAdjustments(state) || clear.pending}
          onClick={() => void clear.invoke("pose.clear", {}, { session })}
        >
          <Eraser data-icon="inline-start" />
          Clear joints
        </Button>
      }
    >
      {state !== undefined ? (
        <>
          <OutsideBanner
            change={outside.change}
            names={changedNames(outside.change?.changed ?? [])}
          />
          {playback !== undefined ? <ClipNotice playback={playback} /> : null}
          <BodyPose state={state} poses={entriesOf(poses)} touchedSeq={outside.touchedSeq} />
          <JointPanel state={state} touchedSeq={outside.touchedSeq} />
          <DigitsPanel
            title="Hands"
            command="hands.set"
            controls={HAND_CONTROLS}
            presets={HAND_PRESETS}
            catalog={entriesOf(hands)}
            digits={state.digits}
            defaultOpen
            touchedSeq={outside.touchedSeq}
          />
          <DigitsPanel
            title="Feet"
            command="feet.set"
            controls={FOOT_CONTROLS}
            presets={FOOT_PRESETS}
            catalog={entriesOf(feet)}
            digits={state.digits}
            defaultOpen={false}
            touchedSeq={outside.touchedSeq}
          />
          <AnimationPanel clips={entriesOf(clips)} playback={playback} />
        </>
      ) : null}
    </SectionFrame>
  );
}
