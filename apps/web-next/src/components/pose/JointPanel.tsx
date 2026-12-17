import { POSE_JOINTS, type Vec3 } from "@exhuman/contracts";
import { RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { useCommand } from "~/hooks/useCommand";
import { cn } from "~/lib/utils";
import { PanelGroup } from "~/shell/SectionPanel";
import { JointMap } from "./JointMap";
import { ProblemText } from "./parts/Feedback";
import { FoldGroup } from "./parts/FoldGroup";
import { SwitchRow } from "./parts/SwitchRow";
import { caughtUp, useSectionSync } from "./parts/sync";
import { useEdit } from "./parts/useEdit";
import { ValueRow } from "./parts/ValueRow";
import { adjustedJoints, centimetres, sideJoint, withAxis, ZERO, type PoseState } from "./state";

const AXES = [0, 1, 2] as const;
const AXIS_NAMES = ["X", "Y", "Z"] as const;
const OFFSET_RANGE = 30;

export const jointLabel = (id: string) => POSE_JOINTS.find((joint) => joint.id === id)?.label ?? id;

type Field = "rotation" | "translation";

// One command carries all three axes, so an edit on one axis must start from
// the newest confirmed vector: sends wait for each other, and an answer counts
// before the section has read it back.
function useJointVector(joint: string, field: Field, confirmed: Vec3, mirror: boolean) {
  const sync = useSectionSync();
  const { invoke } = useCommand(`joint:${field}`);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const newest = useRef<{ readonly vector: Vec3; readonly revision: number | undefined }>({
    vector: confirmed,
    revision: undefined,
  });
  useLayoutEffect(() => {
    const { revision } = newest.current;
    if (revision === undefined || caughtUp(sync, revision))
      newest.current = { vector: confirmed, revision: undefined };
  });
  const sendAxis = async (axis: 0 | 1 | 2, value: number, gesture: string | undefined) => {
    const vector = withAxis(newest.current.vector, axis, value);
    const exit = await invoke(
      "pose.joint",
      {
        joint,
        mirror,
        ...(field === "rotation" ? { rotation: vector } : { translation: vector }),
      },
      {
        session: sync.session,
        quiet: true,
        ...(gesture !== undefined ? { coalesce: `joint.${gesture}` } : {}),
      },
    );
    if (exit._tag === "Success")
      newest.current = { vector, revision: exit.value.change?.revision ?? sync.revision };
    return exit;
  };
  return (axis: 0 | 1 | 2) => (value: number, gesture: string | undefined) => {
    const sent = queue.current.then(() => sendAxis(axis, value, gesture));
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
  touchedSeq,
}: {
  readonly joint: string;
  readonly state: PoseState;
  readonly touchedSeq: number | undefined;
}) {
  const side = sideJoint(joint);
  const [mirror, setMirror] = useState(false);
  const rotation = state.angles[joint] ?? ZERO;
  const offset = centimetres(state.translations[joint] ?? ZERO);
  const rotate = useJointVector(joint, "rotation", rotation, mirror && side !== undefined);
  const move = useJointVector(joint, "translation", offset, false);
  return (
    <div className="flex flex-col">
      {AXES.map((axis) => (
        <ValueRow
          key={axis}
          id={`joint-rotation-${AXIS_NAMES[axis]}`}
          label={`Rotate ${AXIS_NAMES[axis]}`}
          name={`${jointLabel(joint)} rotation ${AXIS_NAMES[axis]}`}
          value={rotation[axis]}
          min={-180}
          max={180}
          step={1}
          unit="°"
          defaultValue={0}
          touchedSeq={touchedSeq}
          send={rotate(axis)}
        />
      ))}
      {side !== undefined ? (
        <SwitchRow
          id="joint-mirror"
          label={`Mirror rotation to the ${side === "left" ? "right" : "left"} side`}
          checked={mirror}
          onChange={setMirror}
        />
      ) : null}
      <FoldGroup level="row" title="Move" meta={offsetText(offset)} defaultOpen={isMoved(offset)}>
        {AXES.map((axis) => (
          <ValueRow
            key={axis}
            id={`joint-offset-${AXIS_NAMES[axis]}`}
            label={`Move ${AXIS_NAMES[axis]}`}
            name={`${jointLabel(joint)} offset ${AXIS_NAMES[axis]}`}
            value={offset[axis]}
            min={-OFFSET_RANGE}
            max={OFFSET_RANGE}
            step={0.1}
            unit="cm"
            defaultValue={0}
            touchedSeq={touchedSeq}
            send={move(axis)}
          />
        ))}
      </FoldGroup>
    </div>
  );
}

const degrees = (vector: Vec3) => vector.map((value) => Math.round(value)).join(" ");

export function JointPanel({
  state,
  touchedSeq,
}: {
  readonly state: PoseState;
  readonly touchedSeq: (...prefixes: ReadonlyArray<string>) => number | undefined;
}) {
  const adjusted = adjustedJoints(state);
  const [selected, setSelected] = useState(() => adjusted[0] ?? "head");
  const [other, setOther] = useState("");
  const reset = useEdit("joint:reset");
  const lookup = useEdit("joint:other");
  const isAdjusted = adjusted.includes(selected);

  // The daemon is the only one that knows the rig's joint names. Writing the
  // joint's current rotation back checks the name without changing the pose.
  const findJoint = async () => {
    const joint = other.trim();
    if (joint === "") return;
    const exit = await lookup.run("pose.joint", { joint, rotation: state.angles[joint] ?? ZERO });
    if (exit._tag === "Success") {
      setSelected(exit.value.output.joint);
      setOther("");
    }
  };

  return (
    <PanelGroup
      title="Joints"
      meta={adjusted.length > 0 ? `${adjusted.length} adjusted` : "none adjusted"}
    >
      <div className="flex gap-2.5">
        <JointMap selected={selected} adjusted={new Set(adjusted)} onSelect={setSelected} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex h-6 items-center gap-1">
            <h3 className="min-w-0 flex-1 truncate text-xs font-medium">{jointLabel(selected)}</h3>
            <Button
              variant="ghost"
              size="xs"
              disabled={!isAdjusted || reset.pending !== undefined}
              onClick={() =>
                void reset.run("pose.joint", {
                  joint: selected,
                  rotation: ZERO,
                  translation: ZERO,
                })
              }
            >
              <RotateCcw data-icon="inline-start" />
              Reset
            </Button>
          </div>
          <ProblemText problem={reset.problem} />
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
                    onClick={() => setSelected(joint)}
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
            <p className="text-2xs leading-snug text-muted-foreground">
              Pick a joint on the figure. Rotations add to the pose.
            </p>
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
            <input
              id="joint-other"
              value={other}
              placeholder="spine_05"
              spellCheck={false}
              aria-invalid={lookup.problem !== undefined || undefined}
              onChange={(event) => setOther(event.target.value)}
              className="h-6 w-full min-w-0 rounded-sm border bg-background px-1.5 font-mono text-2xs outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
            />
          </form>
        </div>
      </div>
      <ProblemText problem={lookup.problem} />
      <div className="mt-2">
        <JointEditor
          key={selected}
          joint={selected}
          state={state}
          touchedSeq={touchedSeq(`angles.${selected}`, `translations.${selected}`)}
        />
      </div>
    </PanelGroup>
  );
}
