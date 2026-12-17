import { useCommand } from "~/hooks/useCommand";
import { ColorField } from "./controls/ColorField";
import { FoldGroup } from "./controls/FoldGroup";
import type { Sync } from "./controls/useConfirmedValue";
import type { Touched } from "./controls/useTouched";
import { ValueRow } from "./controls/ValueRow";
import { HAIR_SWATCHES, humanize, type HairParams } from "./hair";

const KEYS = ["density", "length", "softness"] as const;

export function BrowsPanel({
  params,
  session,
  sync,
  touched,
}: {
  readonly params: HairParams;
  readonly session: string;
  readonly sync: Sync;
  readonly touched: Touched;
}) {
  const { invoke } = useCommand("brows");
  const { brows, color } = params;
  return (
    <FoldGroup title="Brows" defaultOpen meta={brows.color ?? undefined}>
      <ColorField
        name="brows.color"
        label="Color"
        value={brows.color}
        swatches={HAIR_SWATCHES}
        reset={color !== null ? { color, label: "Match the hair color" } : undefined}
        sync={sync}
        touched={touched.at("brows.color")}
        send={(next, coalesce) =>
          invoke("brows.set", { color: next }, { session, quiet: true, coalesce })
        }
      />
      {KEYS.map((key) => (
        <ValueRow
          key={key}
          name={`brows.${key}`}
          label={humanize(key)}
          unit="%"
          value={brows[key]}
          min={brows.ranges[key][0]}
          max={brows.ranges[key][1]}
          step={1}
          sync={sync}
          touched={touched.at(`brows.${key}`)}
          send={(next, coalesce) =>
            invoke("brows.set", { [key]: next }, { session, quiet: true, coalesce })
          }
        />
      ))}
    </FoldGroup>
  );
}
