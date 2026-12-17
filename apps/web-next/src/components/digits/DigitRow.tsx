import type { Side } from "@exhuman/contracts";
import { call, useSend } from "~/components/inspector/calls";
import { ValueRow } from "~/components/inspector/ValueRow";
import { digitId, digitValue, type Digits, type DigitsCommand } from "./digits";

const REST = { value: 0 };

export function DigitRow({
  command,
  kind,
  control,
  digits,
  side,
  touched,
}: {
  readonly command: DigitsCommand;
  readonly kind: "pose" | "shape";
  readonly control: {
    readonly key: string;
    readonly label: string;
    readonly group: string;
    readonly min: number;
    readonly max: number;
    readonly step?: number;
    readonly unit: string;
  };
  readonly digits: Digits;
  readonly side: Side;
  readonly touched: number | undefined;
}) {
  const id = digitId(control.key);
  const send = useSend(id);
  return (
    <ValueRow
      id={id}
      label={control.label}
      name={`${control.group} ${control.label.toLowerCase()}`}
      value={null}
      sides={{
        left: digitValue(digits, "left", control.key),
        right: digitValue(digits, "right", control.key),
        editing: side,
      }}
      min={control.min}
      max={control.max}
      step={control.step ?? 1}
      unit={control.unit}
      rest={REST}
      touched={touched}
      send={(value, coalesce) =>
        send(call(command, { values: { [control.key]: value }, side, kind }), coalesce)
      }
    />
  );
}
