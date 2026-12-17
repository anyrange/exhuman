import type { Side } from "@exhuman/contracts";
import { memo } from "react";
import { ControlRow } from "./controls/ControlRow";
import { NumberField } from "./controls/NumberField";
import { formatNumber } from "./controls/numbers";
import { useAction, useControl } from "./controls/useControl";
import { ValueSlider } from "./controls/ValueSlider";
import { faceEdit, isSet, resetFace, sameFaceControl, type FaceControl } from "./model";

interface FaceRowProps {
  readonly control: FaceControl;
  readonly session: string;
  readonly side: Side;
  readonly touchedSeq: number | undefined;
}

function FaceRowView({ control, session, side, touchedSeq }: FaceRowProps) {
  const effective = control.kind === "anatomy" ? side : "both";
  const edit = useControl({
    site: `face:${control.id}`,
    session,
    params: "face.params",
    value: effective === "right" ? control.right : control.left,
    toCall: (value: number) => faceEdit(control, value, effective),
  });
  const reset = useAction(`face:${control.id}:reset`, session);
  const split = control.left !== control.right && !(edit.dragging && effective === "both");
  const other = effective === "right" ? control.left : control.right;
  const name = control.kind === "anatomy" ? `${control.group} ${control.label}` : control.label;
  const resetCall = isSet(control) ? resetFace([control]) : undefined;
  const id = `face-${control.kind}-${control.key}`;
  const format = (value: number) => formatNumber(value, control.step);

  return (
    <ControlRow
      id={control.id}
      label={<label htmlFor={id}>{control.label}</label>}
      note={split ? `L ${format(control.left)}  R ${format(control.right)}` : undefined}
      error={edit.error ?? reset.error}
      touchedSeq={touchedSeq}
      reset={
        resetCall === undefined
          ? undefined
          : { label: `Reset ${name} to 0`, run: () => void reset.run(resetCall) }
      }
    >
      <ValueSlider
        label={name}
        value={edit.shown}
        min={control.min}
        max={control.max}
        step={control.step}
        marker={
          split
            ? { value: other, label: effective === "right" ? "Left side" : "Right side" }
            : undefined
        }
        onChange={edit.change}
        onCommit={edit.commit}
      />
      <NumberField
        id={id}
        value={split && effective === "both" ? undefined : edit.shown}
        step={control.step}
        invalid={edit.error !== undefined}
        strong={edit.shown !== 0}
        onSubmit={edit.commit}
        onProblem={edit.setError}
      />
    </ControlRow>
  );
}

export const FaceRow = memo(
  FaceRowView,
  (a, b) =>
    sameFaceControl(a.control, b.control) &&
    a.session === b.session &&
    a.touchedSeq === b.touchedSeq &&
    (a.side === b.side || a.control.kind !== "anatomy"),
);
