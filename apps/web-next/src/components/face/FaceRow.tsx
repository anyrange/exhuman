import type { Side } from "@exhuman/contracts";
import { memo } from "react";
import { useSend } from "~/components/inspector/calls";
import { ValueRow } from "~/components/inspector/ValueRow";
import { faceEdit, sameFaceControl, type FaceControl } from "./model";

const REST = { value: 0 };

interface FaceRowProps {
  readonly control: FaceControl;
  readonly side: Side;
  readonly touched: number | undefined;
}

function FaceRowView({ control, side, touched }: FaceRowProps) {
  const sided = control.kind === "anatomy";
  const send = useSend(control.id);
  return (
    <ValueRow
      id={control.id}
      label={control.label}
      name={sided ? `${control.group} ${control.label}` : control.label}
      value={control.left}
      sides={sided ? { left: control.left, right: control.right, editing: side } : undefined}
      min={control.min}
      max={control.max}
      step={control.step}
      rest={REST}
      touched={touched}
      send={(value, coalesce) => send(faceEdit(control, value, side), coalesce)}
    />
  );
}

export const FaceRow = memo(
  FaceRowView,
  (a, b) =>
    sameFaceControl(a.control, b.control) &&
    a.touched === b.touched &&
    (a.side === b.side || a.control.kind !== "anatomy"),
);
