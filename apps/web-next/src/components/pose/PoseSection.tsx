import { useAtomValue } from "@effect/atom-react";
import { FOOT_CONTROLS, FOOT_PRESETS, HAND_CONTROLS, HAND_PRESETS } from "@exhuman/contracts";
import * as Result from "effect/Result";
import { Eraser, Square } from "lucide-react";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { call, useSend } from "~/components/inspector/calls";
import { labelOf, useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { ProblemText } from "~/components/inspector/Feedback";
import { humanize } from "~/components/inspector/numbers";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { HeaderAction, SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead, type SectionRead } from "~/components/inspector/scope";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import { useTouched, type Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { Button } from "~/components/ui/button";
import { UnexpectedOutput } from "~/rpc/errors";
import { eventLogAtom, outsideBySectionAtom } from "~/state/events";
import { AnimationPanel, playbackLine } from "./AnimationPanel";
import { DigitsPanel } from "./DigitsPanel";
import { JointPanel } from "./JointPanel";
import { playbackOf, type Playback } from "./playback";
import { PoseFigure } from "./PoseFigure";
import {
  adjustedJoints,
  changedNames,
  decodePoseState,
  hasAdjustments,
  POSE_STATE_DEPTH,
  poseValues,
  type PoseState,
} from "./state";

function ClipNotice({ playback }: { readonly playback: Playback }) {
  const stop = useAction("animation:notice");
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
          onClick={() => void stop.run(call("animation.stop", {}))}
        >
          <Square data-icon="inline-start" />
          Stop clip
        </Button>
      </div>
      <ProblemText problem={stop.problem} />
    </div>
  );
}

const FULL = { value: 100 };

function BodyPose({ state, touched }: { readonly state: PoseState; readonly touched: Touched }) {
  const poses = useCatalog("poses");
  const choose = useAction("pose:choose");
  const correctives = useAction("pose:correctives");
  const send = useSend("pose:amount");
  const known = poses.rows.length === 0 || poses.rows.some((pose) => pose.id === state.pose);
  return (
    <ControlGroup
      title="Body pose"
      meta={known ? undefined : `${state.pose}, not in the list`}
      touched={touched.at("pose", "amount", "correctives")}
    >
      <div className="flex flex-col gap-1 pb-1">
        <CatalogNotice catalog={poses} what="poses" />
        <OptionGrid
          id="pose"
          label="Pose"
          picture="figure"
          options={poses.rows.map((pose) => ({
            id: pose.id,
            label: labelOf(pose),
            picture: <PoseFigure pose={pose.id} />,
          }))}
          value={state.pose}
          pending={choose.pending}
          problem={choose.problem}
          touched={touched.at("pose")}
          onSelect={(pose) => void choose.run(call("pose.set", { pose }), pose)}
        />
      </div>
      <ValueRow
        id="amount"
        label="Strength"
        name="Pose strength"
        value={state.amount}
        min={0}
        max={100}
        step={1}
        unit="%"
        rest={FULL}
        touched={touched.at("amount")}
        send={(amount, coalesce) => send(call("pose.set", { amount }), coalesce)}
      />
      <SwitchRow
        id="correctives"
        label="Corrective shapes"
        hint="Fixes skin folds at bent joints."
        checked={state.correctives}
        disabled={correctives.pending !== undefined}
        touched={touched.at("correctives")}
        problem={correctives.problem}
        onChange={(next) => void correctives.run(call("pose.set", { correctives: next }))}
      />
    </ControlGroup>
  );
}

function PoseContent({ state, session }: { readonly state: PoseState; readonly session: string }) {
  const outside = useAtomValue(outsideBySectionAtom(session)).pose;
  const playback = playbackOf(useAtomValue(eventLogAtom).activity, session);
  const touched = useTouched(
    useMemo(() => poseValues(state), [state]),
    outside,
  );
  const [joint, setJoint] = useState(() => adjustedJoints(state)[0] ?? "head");
  return (
    <SectionControls
      outside={outside}
      touched={touched}
      names={changedNames(touched.latest.length > 0 ? touched.latest : (outside?.changed ?? []))}
      onReveal={(reveal, key) => {
        const [area, name] = key.split(".");
        if ((area === "angles" || area === "translations") && name !== undefined)
          flushSync(() => setJoint(name));
        reveal();
      }}
    >
      {playback !== undefined ? <ClipNotice playback={playback} /> : null}
      <BodyPose state={state} touched={touched} />
      <JointPanel state={state} touched={touched} selected={joint} onSelect={setJoint} />
      <DigitsPanel
        title="Hands"
        command="hands.set"
        controls={HAND_CONTROLS}
        presets={HAND_PRESETS}
        digits={state.digits}
        defaultOpen
        touched={touched}
      />
      <DigitsPanel
        title="Feet"
        command="feet.set"
        controls={FOOT_CONTROLS}
        presets={FOOT_PRESETS}
        digits={state.digits}
        defaultOpen={false}
        touched={touched}
      />
      <AnimationPanel playback={playback} />
    </SectionControls>
  );
}

const STATE = { depth: POSE_STATE_DEPTH };

const usePoseRead = (session: string): SectionRead<PoseState> => {
  const read = useSectionRead("state.get", STATE, session);
  const value = read.output?.value;
  const decoded = useMemo(
    () => (value === undefined ? undefined : decodePoseState(value)),
    [value],
  );
  if (decoded === undefined) return { ...read, output: undefined };
  return Result.isSuccess(decoded)
    ? { ...read, output: decoded.success }
    : {
        ...read,
        output: undefined,
        failure: new UnexpectedOutput({ command: "state.get", detail: decoded.failure }),
      };
};

function PoseMeta({ state }: { readonly state: PoseState }) {
  const poses = useCatalog("poses");
  const current = poses.rows.find((pose) => pose.id === state.pose);
  const adjusted = adjustedJoints(state).length;
  return (
    <>
      {current !== undefined ? labelOf(current) : humanize(state.pose)}
      {state.amount === 100 ? "" : ` at ${Math.round(state.amount)}%`}
      {adjusted > 0 ? `, ${adjusted} joint${adjusted === 1 ? "" : "s"} adjusted` : ""}
    </>
  );
}

export function PoseSection({ session }: { readonly session: string }) {
  const read = usePoseRead(session);
  const state = read.output;
  return (
    <SectionFrame
      sectionId="pose"
      session={session}
      read={read}
      meta={state === undefined ? undefined : <PoseMeta state={state} />}
      actions={
        <HeaderAction
          icon={Eraser}
          label="Clear joints"
          call={state !== undefined && hasAdjustments(state) ? call("pose.clear", {}) : undefined}
        />
      }
    >
      {state !== undefined ? <PoseContent state={state} session={session} /> : null}
    </SectionFrame>
  );
}
