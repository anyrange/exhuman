import type { Side } from "@exhuman/contracts";
import type { ReactNode } from "react";
import { ControlRow, ResetButton } from "./ControlRow";
import { NumberField } from "./NumberField";
import { differs, formatNumber } from "./numbers";
import { TapeSlider, type Marker } from "./TapeSlider";
import { useLiveEdit, type SendValue } from "./useLiveEdit";

export interface Sides {
  readonly left: number;
  readonly right: number;
  readonly editing: Side;
}

export interface Rest {
  readonly value: number;
  readonly label?: string;
}

export interface ValueRowProps {
  readonly id: string;
  readonly label: string;
  readonly name?: string;
  readonly value: number | null;
  readonly sides?: Sides | undefined;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly decimals?: number;
  readonly unit?: string;
  /** Where the control sits when nobody has set it. Drives the notch, the reset and the tape. */
  readonly rest?: Rest | undefined;
  /** Whether the value is set, when that is not the same as being away from `rest`. */
  readonly set?: boolean | undefined;
  readonly marker?: Marker | undefined;
  readonly note?: ReactNode;
  readonly adornment?: ((value: number) => ReactNode) | undefined;
  readonly disabled?: boolean;
  readonly touched?: number | undefined;
  readonly action?: ReactNode;
  readonly send: SendValue<number>;
}

export function ValueRow({
  id,
  label,
  name = label,
  value,
  sides,
  min,
  max,
  step,
  decimals,
  unit = "",
  rest,
  set,
  marker,
  note,
  adornment,
  disabled = false,
  touched,
  action,
  send,
}: ValueRowProps) {
  const confirmed =
    sides === undefined ? value : sides.editing === "right" ? sides.right : sides.left;
  const edit = useLiveEdit<number | null>({
    name: id,
    value: confirmed,
    send: (next, coalesce) => send(next ?? 0, coalesce),
  });
  const off = disabled || edit.problem?.unavailable === true;
  const split =
    sides !== undefined && sides.left !== sides.right && !(edit.editing && sides.editing === "both")
      ? sides
      : undefined;
  const mixed = split !== undefined && split.editing === "both";
  const at = edit.shown ?? rest?.value ?? min;
  const away =
    rest !== undefined &&
    (differs(at, rest.value, step) || (mixed && differs(split.right, rest.value, step)));
  const bright = set === undefined ? away : set || edit.editing;
  const text = (number: number) => `${formatNumber(number, step, decimals)}${unit}`;
  const other = split?.editing === "right" ? split.left : split?.right;

  return (
    <ControlRow
      id={id}
      label={label}
      htmlFor={`${id}-value`}
      note={
        split === undefined ? (
          note
        ) : (
          <>
            <span className="text-muted-foreground">L</span>{" "}
            {formatNumber(split.left, step, decimals)}{" "}
            <span className="text-muted-foreground">R</span>{" "}
            {formatNumber(split.right, step, decimals)}
          </>
        )
      }
      adornment={adornment?.(at)}
      problem={edit.problem}
      touched={touched}
      action={
        action ??
        (away && !off ? (
          <ResetButton
            label={rest.label ?? `Reset ${name} to ${text(rest.value)}`}
            run={() => edit.commit(rest.value)}
          />
        ) : undefined)
      }
    >
      <TapeSlider
        label={name}
        value={at}
        min={min}
        max={max}
        step={step}
        bright={bright}
        rest={rest?.value}
        marker={
          split !== undefined && other !== undefined
            ? { value: other, label: split.editing === "right" ? "Left side" : "Right side" }
            : marker
        }
        disabled={off}
        onChange={edit.change}
        onCommit={edit.commit}
      />
      <NumberField
        id={`${id}-value`}
        label={`${name} value`}
        value={mixed ? undefined : (edit.shown ?? undefined)}
        step={step}
        decimals={decimals}
        unit={unit}
        empty={mixed ? "mixed" : "unset"}
        disabled={off}
        invalid={edit.problem !== undefined && !edit.problem.unavailable}
        strong={bright}
        onSubmit={edit.commit}
        onProblem={edit.setProblem}
      />
    </ControlRow>
  );
}
