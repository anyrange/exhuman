import type { WornGarment } from "@exhuman/contracts";
import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { ColorField } from "~/components/hair/controls/ColorField";
import { ControlError, TouchMark } from "~/components/hair/controls/TouchMark";
import { useAction } from "~/components/hair/controls/useAction";
import type { Sync } from "~/components/hair/controls/useConfirmedValue";
import type { Touched } from "~/components/hair/controls/useTouched";
import { ValueRow } from "~/components/hair/controls/ValueRow";
import { humanize } from "~/components/hair/hair";
import { useCommand } from "~/hooks/useCommand";
import {
  DYES,
  fitControls,
  regionColor,
  regionFabric,
  regionLabel,
  type FitSwitch,
  type Wardrobe,
} from "./clothing";

export interface GarmentEditorProps {
  readonly item: WornGarment;
  readonly session: string;
  readonly sync: Sync;
  readonly touched: Touched;
  readonly fabrics: ReadonlyArray<string>;
  readonly ranges: Wardrobe["fitRanges"];
}

interface RegionProps extends GarmentEditorProps {
  readonly region: string;
}

function RegionPicker({
  item,
  region,
  onPick,
}: {
  readonly item: WornGarment;
  readonly region: string;
  readonly onPick: (region: string) => void;
}) {
  return (
    <ToggleGroup
      size="sm"
      spacing={1}
      variant="outline"
      aria-label={`Part of ${item.name}`}
      className="mb-1 w-full flex-wrap"
      value={[region]}
      onValueChange={([next]) => {
        if (next !== undefined) onPick(next);
      }}
    >
      {item.regions.map((entry) => (
        <ToggleGroupItem key={entry} value={entry}>
          <span
            aria-hidden
            className="size-2.5 rounded-full ring-1 ring-foreground/20 ring-inset"
            style={{ backgroundColor: regionColor(item, entry) ?? "transparent" }}
          />
          {regionLabel(entry)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function FabricSelect({ item, region, session, touched, fabrics }: RegionProps) {
  const action = useAction(`fabric:${item.id}:${region}`, session);
  const fabric = regionFabric(item, region);
  if (fabric === null) return null;
  const ids = fabrics.includes(fabric) ? fabrics : [fabric, ...fabrics];
  const items = ids.map((value) => ({ value, label: humanize(value) }));
  const label = `fabric-${item.id}-${region}`;
  return (
    <div
      className="relative -mx-1.5 rounded-md px-1.5 py-1.5"
      data-control={`${item.preset ?? item.type}.${region}.fabric`}
    >
      <TouchMark tick={touched.at(`${item.id}/${region}/fabric`)} />
      <div className="relative flex items-center justify-between gap-2 text-xs">
        <span id={label}>Fabric</span>
        <Select
          items={items}
          value={fabric}
          disabled={action.pending}
          onValueChange={(next) => {
            if (next !== null && next !== fabric)
              void action.run("clothing.fit", { garment: item.id, region, fabric: next });
          }}
        >
          <SelectTrigger
            size="sm"
            aria-labelledby={label}
            aria-invalid={action.error !== undefined || undefined}
            className="w-40"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((entry) => (
                <SelectItem key={entry.value} value={entry.value}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <ControlError message={action.error} />
    </div>
  );
}

function FitToggle({
  control,
  item,
  region,
  session,
  touched,
}: RegionProps & { readonly control: FitSwitch }) {
  const action = useAction(`fit:${item.id}:${region}:${control.key}`, session);
  const id = `fit-${item.id}-${region}-${control.key}`;
  return (
    <div className="relative -mx-1.5 rounded-md px-1.5 py-1.5">
      <TouchMark tick={touched.at(`${item.id}/${region}/fit.${control.key}`)} />
      <div className="relative flex items-center justify-between gap-2 text-xs">
        <label htmlFor={id}>{control.label}</label>
        <Switch
          id={id}
          size="sm"
          checked={control.value}
          disabled={action.pending}
          onCheckedChange={(next) =>
            void action.run("clothing.fit", {
              garment: item.id,
              region,
              values: { [control.key]: next },
            })
          }
        />
      </div>
      <ControlError message={action.error} />
    </div>
  );
}

function RegionControls(props: RegionProps) {
  const { item, region, session, sync, touched, ranges } = props;
  const { invoke } = useCommand(`garment:${item.id}:${region}`);
  const { sliders, switches } = fitControls(item.detail?.[region]?.fit ?? {}, ranges);
  const short = item.id.slice(0, 8);
  return (
    <>
      <ColorField
        name={`dye.${short}.${region}`}
        label="Dye"
        value={regionColor(item, region)}
        swatches={DYES}
        sync={sync}
        touched={touched.at(`${item.id}/${region}/color`)}
        send={(color, coalesce) =>
          invoke(
            "clothing.dye",
            { garment: item.id, color, region },
            { session, quiet: true, coalesce },
          )
        }
      />
      <FabricSelect {...props} />
      {switches.map((control) => (
        <FitToggle key={control.key} {...props} control={control} />
      ))}
      {sliders.map(({ key, label, unit, value, min, max, step, neutral }) => (
        <ValueRow
          key={key}
          name={`fit.${short}.${region}.${key}`}
          label={label}
          unit={unit}
          value={value}
          min={min}
          max={max}
          step={step}
          emphasised={neutral !== undefined && neutral !== value}
          reset={
            neutral === undefined
              ? undefined
              : { value: neutral, label: `Back to ${neutral}${unit}` }
          }
          sync={sync}
          touched={touched.at(`${item.id}/${region}/fit.${key}`)}
          send={(next, coalesce) =>
            invoke(
              "clothing.fit",
              { garment: item.id, region, values: { [key]: next } },
              { session, quiet: true, coalesce },
            )
          }
        />
      ))}
      {sliders.length + switches.length === 0 ? (
        <p className="py-1 text-2xs text-muted-foreground">
          This part has no fit of its own. It follows the rest of the garment.
        </p>
      ) : null}
    </>
  );
}

export function GarmentEditor(props: GarmentEditorProps) {
  const { item } = props;
  const [picked, setPicked] = useState("whole");
  const region = item.regions.includes(picked) ? picked : (item.regions[0] ?? "whole");
  return (
    <div className="flex flex-col pt-1">
      {item.regions.length > 1 ? (
        <RegionPicker item={item} region={region} onPick={setPicked} />
      ) : null}
      <RegionControls key={region} {...props} region={region} />
    </div>
  );
}
