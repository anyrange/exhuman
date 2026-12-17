import type { FaceExpression } from "@exhuman/contracts";
import type { KeyboardEvent, PointerEvent } from "react";
import { Button } from "~/components/ui/button";
import { call, useSend } from "~/components/inspector/calls";
import { ProblemText } from "~/components/inspector/Feedback";
import { useLiveEdit } from "~/components/inspector/useLiveEdit";

type Gaze = readonly [number, number];

const clamp = (value: number) => Math.round(Math.min(1, Math.max(-1, value)) * 100) / 100;

// lookX is named from the character's side, so a positive value moves the eyes to screen left.
export const gazeAt = (
  point: { readonly x: number; readonly y: number },
  box: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
): Gaze => [
  clamp(1 - (2 * (point.x - box.left)) / box.width),
  clamp(1 - (2 * (point.y - box.top)) / box.height),
];

export const gazeKey = ([x, y]: Gaze, key: string, large: boolean): Gaze | undefined => {
  const step = large ? 0.2 : 0.05;
  switch (key) {
    case "ArrowLeft":
      return [clamp(x + step), y];
    case "ArrowRight":
      return [clamp(x - step), y];
    case "ArrowUp":
      return [x, clamp(y + step)];
    case "ArrowDown":
      return [x, clamp(y - step)];
    case "Home":
      return [0, 0];
    default:
      return undefined;
  }
};

function Eye({ gaze: [x, y] }: { readonly gaze: Gaze }) {
  return (
    <svg viewBox="0 0 60 32" className="h-9 w-17" aria-hidden>
      <path
        d="M2 17 Q 30 -9 58 17 Q 30 36 2 17 Z"
        className="fill-card stroke-muted-foreground/60"
        strokeWidth="1"
      />
      <circle cx={30 - x * 13} cy={16 - y * 5} r="7.5" className="fill-tape" />
      <circle cx={30 - x * 13} cy={16 - y * 5} r="3" className="fill-tape-foreground" />
    </svg>
  );
}

export function GazePad({ gaze }: { readonly gaze: FaceExpression["gaze"] }) {
  const send = useSend("face.gaze");
  const edit = useLiveEdit<Gaze>({
    name: "face.gaze",
    value: [gaze.x, gaze.y],
    send: (value, coalesce) => send(call("face.expression", { gaze: value }), coalesce),
  });
  const [x, y] = edit.shown;

  const follow = (event: PointerEvent<HTMLDivElement>) =>
    gazeAt({ x: event.clientX, y: event.clientY }, event.currentTarget.getBoundingClientRect());
  const press = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = gazeKey(edit.shown, event.key, event.shiftKey);
    if (next === undefined) return;
    event.preventDefault();
    edit.commit(next);
  };

  return (
    <div className="flex flex-col gap-1">
      <div
        role="group"
        aria-label={`Gaze target, ${x.toFixed(2)} across, ${y.toFixed(2)} up. Drag, or use the arrow keys; Home centers.`}
        tabIndex={0}
        data-gaze
        className="relative h-20 cursor-crosshair touch-none overflow-hidden rounded-sm border bg-muted outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onKeyDown={press}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          edit.change(follow(event));
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) edit.change(follow(event));
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) edit.commit(follow(event));
        }}
        onPointerCancel={() => edit.commit(edit.shown)}
      >
        <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-border" />
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-border" />
        <div className="absolute inset-0 flex items-center justify-center gap-5">
          <Eye gaze={edit.shown} />
          <Eye gaze={edit.shown} />
        </div>
        <span
          aria-hidden
          className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-foreground bg-card"
          style={{ left: `${50 - x * 50}%`, top: `${50 - y * 50}%` }}
        />
      </div>
      <div className="flex h-5 items-center gap-3 font-mono text-2xs text-muted-foreground">
        <span>across {x.toFixed(2)}</span>
        <span>up {y.toFixed(2)}</span>
        {x !== 0 || y !== 0 ? (
          <div className="ml-auto">
            <Button variant="ghost" size="xs" onClick={() => edit.commit([0, 0])}>
              Center
            </Button>
          </div>
        ) : null}
      </div>
      <ProblemText problem={edit.problem} />
    </div>
  );
}
