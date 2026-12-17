import { POSE_JOINTS } from "@exhuman/contracts";
import { cn } from "~/lib/utils";

const CENTER: Readonly<Record<string, readonly [number, number]>> = {
  head: [60, 17],
  neck_01: [60, 38],
  spine_04: [60, 60],
  spine_02: [60, 82],
  pelvis: [60, 104],
};

const LEFT: Readonly<Record<string, readonly [number, number]>> = {
  clavicle: [72, 45],
  upperarm: [84, 52],
  lowerarm: [94, 82],
  hand: [102, 110],
  thigh: [71, 112],
  calf: [74, 150],
  foot: [76, 186],
  ball: [83, 197],
};

const position = (joint: string): readonly [number, number] => {
  const center = CENTER[joint];
  if (center !== undefined) return center;
  const spot = LEFT[joint.slice(0, -2)] ?? [60, 60];
  return joint.endsWith("_l") ? spot : [120 - spot[0], spot[1]];
};

const BONES = [
  ["head", "neck_01", "spine_04", "spine_02", "pelvis"],
  ...["_l", "_r"].flatMap((side) => [
    ["neck_01", `clavicle${side}`, `upperarm${side}`, `lowerarm${side}`, `hand${side}`],
    ["pelvis", `thigh${side}`, `calf${side}`, `foot${side}`, `ball${side}`],
  ]),
].map((bones) => bones.map((joint) => position(joint).join(",")).join(" "));

// Drawn as the character faces the viewer: its left side is on the right.
export function JointMap({
  selected,
  adjusted,
  onSelect,
}: {
  readonly selected: string;
  readonly adjusted: ReadonlySet<string>;
  readonly onSelect: (joint: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Joints"
      className="relative h-[206px] w-[120px] shrink-0 rounded-md border bg-background"
    >
      <svg aria-hidden viewBox="0 0 120 206" className="absolute inset-0 text-input" fill="none">
        <circle cx={60} cy={17} r={10} stroke="currentColor" strokeWidth={2} />
        {BONES.map((points) => (
          <polyline
            key={points}
            points={points}
            stroke="currentColor"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      <span className="absolute top-1.5 left-2 font-mono text-2xs text-muted-foreground">R</span>
      <span className="absolute top-1.5 right-2 font-mono text-2xs text-muted-foreground">L</span>
      {POSE_JOINTS.map((joint) => {
        const [x, y] = position(joint.id);
        const active = joint.id === selected;
        return (
          <button
            key={joint.id}
            type="button"
            title={joint.label}
            aria-label={adjusted.has(joint.id) ? `${joint.label}, adjusted` : joint.label}
            aria-pressed={active}
            data-joint={joint.id}
            data-adjusted={adjusted.has(joint.id) || undefined}
            onClick={() => onSelect(joint.id)}
            style={{ left: x, top: y }}
            className="group/joint absolute grid size-4 -translate-1/2 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              className={cn(
                "size-2 rounded-full border border-muted-foreground bg-card group-hover/joint:border-foreground",
                adjusted.has(joint.id) && "border-tape bg-tape",
                active && "size-3 border-2 border-foreground",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
