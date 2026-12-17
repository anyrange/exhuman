import type { Side } from "@exhuman/contracts";
import { useState } from "react";
import { call, useSend } from "~/components/inspector/calls";
import { ColorRow, type Swatch } from "~/components/inspector/ColorRow";
import { ControlGroup, GroupReset } from "~/components/inspector/ControlGroup";
import { SidePicker } from "~/components/inspector/Segments";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import type { Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { DigitRow } from "./DigitRow";
import { digitId, digitValue, setKeys, type Digits, type DigitsCommand } from "./digits";
import { shapeRow, type ShapeControl } from "./shapes";

const POLISHES: ReadonlyArray<Swatch> = [
  { color: "#f3d9cf", name: "Sheer pink" },
  { color: "#e8a5a0", name: "Rose" },
  { color: "#c8102e", name: "Red" },
  { color: "#7b1e3a", name: "Wine" },
  { color: "#3b2a55", name: "Plum" },
  { color: "#1f2f5c", name: "Navy" },
  { color: "#101014", name: "Black" },
  { color: "#f7f5f0", name: "White" },
];

interface RowProps {
  readonly command: DigitsCommand;
  readonly control: ShapeControl;
  readonly digits: Digits;
  readonly side: Side;
  readonly touched: Touched;
}

function PlateSwitch({ command, control, digits, side, touched }: RowProps) {
  const id = digitId(control.key);
  const action = useAction(id);
  const left = digitValue(digits, "left", control.key) > 0;
  const right = digitValue(digits, "right", control.key) > 0;
  return (
    <SwitchRow
      id={id}
      label={control.label}
      hint={
        side === "both" && left !== right
          ? `Only the ${left ? "left" : "right"} side has them.`
          : "The other nail controls need these."
      }
      checked={side === "right" ? right : left}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched.at(id)}
      onChange={(on) =>
        void action.run(
          call(command, { values: { [control.key]: on ? 100 : 0 }, side, kind: "shape" }),
        )
      }
    />
  );
}

const CHANNELS = ["Red", "Green", "Blue"] as const;

const hexPair = (value: number) => Math.round(value).toString(16).padStart(2, "0");

export const polishColor = (digits: Digits, side: "left" | "right", prefix: string) => {
  const values = CHANNELS.map((channel) => digitValue(digits, side, `${prefix}${channel}`));
  return values.every((value) => value === 0) ? null : `#${values.map(hexPair).join("")}`;
};

export const polishValues = (prefix: string, color: string) =>
  Object.fromEntries(
    CHANNELS.map((channel, index) => [
      `${prefix}${channel}`,
      Number.parseInt(color.slice(1 + index * 2, 3 + index * 2), 16),
    ]),
  );

function PolishColor({ command, control, digits, side, touched }: RowProps) {
  const prefix = control.key.slice(0, -"Red".length);
  const id = digitId(shapeRow(control.key));
  const send = useSend(id);
  return (
    <ColorRow
      id={id}
      label="Polish color"
      value={polishColor(digits, side === "right" ? "right" : "left", prefix)}
      unset="black"
      swatches={POLISHES}
      reset={{ color: "#000000", label: "Reset polish color to black" }}
      touched={touched.at(id)}
      send={(color, coalesce) =>
        send(call(command, { values: polishValues(prefix, color), side, kind: "shape" }), coalesce)
      }
    />
  );
}

const rowFor = (control: ShapeControl) =>
  control.step === 100
    ? PlateSwitch
    : /Plate(Red|Green|Blue)$/.test(control.key)
      ? PolishColor
      : undefined;

const groupsOf = (controls: ReadonlyArray<ShapeControl>) => [
  ...new Set(controls.map((control) => control.group)),
];

export function ShapePanel({
  title,
  command,
  controls,
  digits,
  touched,
}: {
  readonly title: "Hands" | "Feet";
  readonly command: DigitsCommand;
  readonly controls: ReadonlyArray<ShapeControl>;
  readonly digits: Digits;
  readonly touched: Touched;
}) {
  const [side, setSide] = useState<Side>("both");
  const reset = useAction(`${command}:shape-reset`);
  const keys = controls.map((control) => control.key);
  const set = setKeys(digits, "both", keys);
  const touchedIn = (members: ReadonlyArray<ShapeControl>) =>
    touched.at(...members.map((control) => digitId(shapeRow(control.key))));
  return (
    <ControlGroup
      title={title}
      meta={set.length > 0 ? `${set.length} of ${keys.length} set` : `${keys.length} controls`}
      defaultOpen={false}
      touched={touchedIn(controls)}
      problem={reset.problem}
      action={
        set.length > 0 ? (
          <GroupReset
            disabled={reset.pending !== undefined}
            onReset={() =>
              void reset.run(
                call(command, {
                  values: Object.fromEntries(set.map((key) => [key, 0])),
                  side: "both",
                  kind: "shape",
                }),
              )
            }
          />
        ) : undefined
      }
    >
      <div className="pb-1">
        <SidePicker label={`${title} side`} side={side} fill onSide={setSide} />
      </div>
      {groupsOf(controls).map((group) => {
        const members = controls.filter((control) => control.group === group);
        const count = setKeys(
          digits,
          side,
          members.map((control) => control.key),
        ).length;
        return (
          <ControlGroup
            key={group}
            level="row"
            context={title}
            title={group}
            meta={count > 0 ? `${count} set` : undefined}
            defaultOpen={false}
            touched={touchedIn(members)}
          >
            {members
              .filter((control) => !/Plate(Green|Blue)$/.test(control.key))
              .map((control) => {
                const Row = rowFor(control);
                const props = { command, control, digits, side };
                return Row === undefined ? (
                  <DigitRow
                    key={`${control.key}.${side}`}
                    {...props}
                    kind="shape"
                    touched={touched.at(digitId(control.key))}
                  />
                ) : (
                  <Row key={`${control.key}.${side}`} {...props} touched={touched} />
                );
              })}
          </ControlGroup>
        );
      })}
    </ControlGroup>
  );
}
