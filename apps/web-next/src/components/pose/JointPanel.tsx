import { useAtomValue } from "@effect/atom-react";
import type { Vec3 } from "@exhuman/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { call, useSend } from "~/components/inspector/calls";
import { ControlGroup, GroupReset } from "~/components/inspector/ControlGroup";
import { Hint, ProblemText } from "~/components/inspector/Feedback";
import { useSectionScope } from "~/components/inspector/scope";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import type { Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { JointMap } from "./JointMap";
import {
  adjustedJoints,
  centimetres,
  jointLabel,
  sideJoint,
  withAxis,
  ZERO,
  type PoseState,
} from "./state";

const AXES = [0, 1, 2] as const;
const AXIS_NAMES = ["X", "Y", "Z"] as const;
const OFFSET_RANGE = 30;
const REST = { value: 0 };

type Field = "rotation" | "translation";

// One command carries all three axes, so an edit on one axis must start from
// the newest confirmed vector: sends wait for each other, and an answer counts
// before the section has read it back.
function useJointVector(joint: string, field: Field, confirmed: Vec3, mirror: boolean) {
  const reached = useAtomValue(useSectionScope().confirmed);
  const send = useSend(`joint:${field}`);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const newest = useRef<{ readonly vector: Vec3; readonly revision: number | undefined }>({
    vector: confirmed,
    revision: undefined,
  });
  useLayoutEffect(() => {
    const { revision } = newest.current;
    if (revision === undefined || reached >= revision)
      newest.current = { vector: confirmed, revision: undefined };
  });
  const sendAxis = async (axis: 0 | 1 | 2, value: number, coalesce: string) => {
    const vector = withAxis(newest.current.vector, axis, value);
    const exit = await send(
      call("pose.joint", {
        joint,
        mirror,
        ...(field === "rotation" ? { rotation: vector } : { translation: vector }),
      }),
      coalesce,
    );
    if (exit._tag === "Success")
      newest.current = { vector, revision: exit.value.change?.revision ?? 0 };
    return exit;
  };
  return (axis: 0 | 1 | 2) => (value: number, coalesce: string) => {
    const sent = queue.current.then(() => sendAxis(axis, value, coalesce));
    queue.current = sent;
    return sent;
  };
}

const isMoved = (offset: Vec3) => offset.some((value) => value !== 0);

const offsetText = (offset: Vec3) =>
  isMoved(offset)
    ? `${offset.map((value) => value.toFixed(1)).join(" ")} cm`
    : "shifts the joint off the pose";

function JointEditor({
  joint,
  state,
  touched,
}: {
  readonly joint: string;
  readonly state: PoseState;
  readonly touched: Touched;
}) {
  const side = sideJoint(joint);
  const [mirror, setMirror] = useState(false);
  const rotation = state.angles[joint] ?? ZERO;
  const offset = centimetres(state.translations[joint] ?? ZERO);
  const rotate = useJointVector(joint, "rotation", rotation, mirror && side !== undefined);
  const move = useJointVector(joint, "translation", offset, false);
  const rotated = touched.at(`angles.${joint}`);
  const moved = touched.at(`translations.${joint}`);
  return (
    <div className="flex flex-col pt-1" data-control={`angles.${joint}`}>
      {AXES.map((axis) => (
        <ValueRow
          key={axis}
          id={`${joint}.rotate.${AXIS_NAMES[axis]}`}
          label={`Rotate ${AXIS_NAMES[axis]}`}
          name={`${jointLabel(joint)} rotation ${AXIS_NAMES[axis]}`}
          value={rotation[axis]}
          min={-180}
          max={180}
          step={1}
          unit="°"
          rest={REST}
          touched={rotated}
          send={rotate(axis)}
        />
      ))}
      {side !== undefined ? (
        <SwitchRow
          id={`${joint}.mirror`}
          label={`Mirror rotation to the ${side === "left" ? "right" : "left"} side`}
          checked={mirror}
          onChange={setMirror}
        />
      ) : null}
      <div data-control={`translations.${joint}`}>
        <ControlGroup
          level="row"
          title="Move"
          meta={offsetText(offset)}
          defaultOpen={isMoved(offset)}
          touched={moved}
        >
          {AXES.map((axis) => (
            <ValueRow
              key={axis}
              id={`${joint}.move.${AXIS_NAMES[axis]}`}
              label={`Move ${AXIS_NAMES[axis]}`}
              name={`${jointLabel(joint)} offset ${AXIS_NAMES[axis]}`}
              value={offset[axis]}
              min={-OFFSET_RANGE}
              max={OFFSET_RANGE}
              step={0.1}
              unit="cm"
              rest={REST}
              touched={moved}
              send={move(axis)}
            />
          ))}
        </ControlGroup>
      </div>
    </div>
  );
}

const degrees = (vector: Vec3) => vector.map((value) => Math.round(value)).join(" ");

export function JointPanel({
  state,
  touched,
  selected,
  onSelect,
}: {
  readonly state: PoseState;
  readonly touched: Touched;
  readonly selected: string;
  readonly onSelect: (joint: string) => void;
}) {
  const adjusted = adjustedJoints(state);
  const [other, setOther] = useState("");
  const reset = useAction("joint:reset");
  const lookup = useAction("joint:other");

  // The daemon is the only one that knows the rig's joint names. Writing the joint's current
  // rotation back checks the name without changing the pose.
  const findJoint = async () => {
    const joint = other.trim();
    if (joint === "") return;
    const exit = await lookup.run(
      call("pose.joint", { joint, rotation: state.angles[joint] ?? ZERO }),
    );
    if (exit._tag === "Success") {
      onSelect(exit.value.output.joint);
      setOther("");
    }
  };

  return (
    <ControlGroup
      title="Joints"
      meta={adjusted.length > 0 ? `${adjusted.length} adjusted` : "none adjusted"}
      touched={touched.under("angles.", "translations.")}
      problem={reset.problem}
      action={
        adjusted.includes(selected) ? (
          <GroupReset
            label={`Reset ${jointLabel(selected).toLowerCase()}`}
            disabled={reset.pending !== undefined}
            onReset={() =>
              void reset.run(
                call("pose.joint", { joint: selected, rotation: ZERO, translation: ZERO }),
              )
            }
          />
        ) : undefined
      }
    >
      <div className="flex gap-2.5">
        <JointMap selected={selected} adjusted={new Set(adjusted)} onSelect={onSelect} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="flex h-6 items-center truncate text-xs font-medium">
            {jointLabel(selected)}
          </h3>
          {adjusted.length > 0 ? (
            <ul
              className="-mx-1 flex max-h-28 flex-col overflow-y-auto"
              aria-label="Adjusted joints"
            >
              {adjusted.map((joint) => (
                <li key={joint}>
                  <button
                    type="button"
                    data-adjusted-joint={joint}
                    aria-pressed={joint === selected}
                    onClick={() => onSelect(joint)}
                    className={cn(
                      "flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left text-2xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                      joint === selected && "bg-accent",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{jointLabel(joint)}</span>
                    <span className="shrink-0 font-mono text-muted-foreground">
                      {state.angles[joint] !== undefined ? degrees(state.angles[joint]) : "moved"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Hint>Pick a joint on the figure. Rotations add to the pose.</Hint>
          )}
          <form
            className="mt-auto flex flex-col gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              void findJoint();
            }}
          >
            <label htmlFor="joint-other" className="text-2xs text-muted-foreground">
              Other rig joint
            </label>
            <Input
              id="joint-other"
              value={other}
              placeholder="spine_05"
              spellCheck={false}
              aria-invalid={lookup.problem !== undefined || undefined}
              onChange={(event) => {
                setOther(event.target.value);
                lookup.setProblem(undefined);
              }}
              className="font-mono"
            />
          </form>
        </div>
      </div>
      <ProblemText problem={lookup.problem} />
      <JointEditor key={selected} joint={selected} state={state} touched={touched} />
    </ControlGroup>
  );
}
