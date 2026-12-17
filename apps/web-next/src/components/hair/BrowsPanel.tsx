import { call, useSend } from "~/components/inspector/calls";
import { ColorRow } from "~/components/inspector/ColorRow";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { humanize } from "~/components/inspector/numbers";
import type { Touched } from "~/components/inspector/touched";
import { ValueRow } from "~/components/inspector/ValueRow";
import { HAIR_SWATCHES, type HairParams } from "./hair";

const KEYS = ["density", "length", "softness"] as const;

export function BrowsPanel({
  params,
  touched,
}: {
  readonly params: HairParams;
  readonly touched: Touched;
}) {
  const send = useSend("brows");
  const { brows, color } = params;
  return (
    <ControlGroup title="Brows" meta={brows.color ?? undefined} touched={touched.under("brows.")}>
      <ColorRow
        id="brows.color"
        label="Color"
        name="Brow color"
        value={brows.color}
        swatches={HAIR_SWATCHES}
        reset={color !== null ? { color, label: "Match the hair color" } : undefined}
        touched={touched.at("brows.color")}
        send={(next, coalesce) => send(call("brows.set", { color: next }), coalesce)}
      />
      {KEYS.map((key) => (
        <ValueRow
          key={key}
          id={`brows.${key}`}
          label={humanize(key)}
          name={`Brow ${key}`}
          unit="%"
          value={brows[key]}
          min={brows.ranges[key][0]}
          max={brows.ranges[key][1]}
          step={1}
          touched={touched.at(`brows.${key}`)}
          send={(next, coalesce) => send(call("brows.set", { [key]: next }), coalesce)}
        />
      ))}
    </ControlGroup>
  );
}
