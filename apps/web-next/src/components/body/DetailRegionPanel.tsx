import type { DetailControl, DetailRegion, MuscleDefinition, Side } from "@exhuman/contracts";
import { useState } from "react";
import { call, useSend } from "~/components/inspector/calls";
import { ControlGroup, GroupReset } from "~/components/inspector/ControlGroup";
import { Hint } from "~/components/inspector/Feedback";
import { SidePicker } from "~/components/inspector/Segments";
import type { Touched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { ValueRow } from "~/components/inspector/ValueRow";
import { detailId, type DetailRegionId } from "./params";

const REST = { value: 0 };

function DetailRow({
  control,
  side,
  region,
  title,
  touched,
}: {
  readonly control: DetailControl;
  readonly side: Side;
  readonly region: DetailRegionId;
  readonly title: string;
  readonly touched: number | undefined;
}) {
  const id = detailId(region, control.key);
  const send = useSend(id);
  return (
    <ValueRow
      id={id}
      label={control.label}
      name={`${title} ${control.label.toLowerCase()}`}
      value={null}
      sides={{ left: control.left ?? 0, right: control.right ?? 0, editing: side }}
      min={control.min}
      max={control.max}
      step={1}
      unit={control.unit}
      rest={REST}
      touched={touched}
      send={(value, coalesce) =>
        send(call("body.detail", { region, values: { [control.key]: value }, side }), coalesce)
      }
    />
  );
}

export function DetailRegionPanel({
  title,
  region,
  detail,
  touched,
}: {
  readonly title: string;
  readonly region: DetailRegionId;
  readonly detail: DetailRegion;
  readonly touched: Touched;
}) {
  const [side, setSide] = useState<Side>("both");
  const reset = useAction(`body.${region}.reset`);
  const set = detail.controls.filter((control) => control.left || control.right);
  return (
    <ControlGroup
      title={title}
      meta={set.length > 0 ? `${set.length} of ${detail.controls.length} set` : undefined}
      touched={touched.under(`body.${region}.`)}
      problem={reset.problem}
      action={
        set.length > 0 ? (
          <GroupReset
            disabled={reset.pending !== undefined}
            onReset={() =>
              void reset.run(
                call("body.detail", {
                  region,
                  values: Object.fromEntries(set.map((control) => [control.key, 0])),
                  side: "both",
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
      {detail.controls.map((control) => (
        <DetailRow
          key={`${control.key}.${side}`}
          control={control}
          side={side}
          region={region}
          title={title}
          touched={touched.at(detailId(region, control.key))}
        />
      ))}
    </ControlGroup>
  );
}

export function MuscleDefinitionPanel({
  definition,
  touched,
}: {
  readonly definition: MuscleDefinition;
  readonly touched: Touched;
}) {
  const send = useSend("body.muscleDefinition");
  return (
    <ControlGroup
      title="Muscle definition"
      meta={definition.available ? undefined : "unavailable"}
      touched={touched.at("body.muscleDefinition")}
    >
      <ValueRow
        id="body.muscleDefinition"
        label="Amount"
        name="Muscle definition"
        value={definition.value}
        min={definition.min}
        max={definition.max}
        step={1}
        unit="%"
        rest={REST}
        disabled={!definition.available}
        touched={touched.at("body.muscleDefinition")}
        send={(amount, coalesce) =>
          send(
            call("body.detail", { region: "muscleDefinition", values: { value: amount } }),
            coalesce,
          )
        }
      />
      {definition.reason !== undefined ? <Hint>{definition.reason}</Hint> : null}
    </ControlGroup>
  );
}
