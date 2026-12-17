import type { GroomControl } from "@exhuman/contracts";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useCommand } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import { FoldGroup } from "./controls/FoldGroup";
import { ControlError, TouchMark } from "./controls/TouchMark";
import { useAction } from "./controls/useAction";
import type { Sync } from "./controls/useConfirmedValue";
import type { Touched } from "./controls/useTouched";
import { ValueRow } from "./controls/ValueRow";
import {
  groomGroups,
  groomSpec,
  overriddenZones,
  ZONES,
  zoneValue,
  type HairParams,
  type Zone,
} from "./hair";

interface GroomProps {
  readonly params: HairParams;
  readonly session: string;
  readonly sync: Sync;
  readonly touched: Touched;
}

function GroomRow({
  control,
  zone,
  params,
  session,
  sync,
  touched,
}: GroomProps & { readonly control: GroomControl; readonly zone: Zone }) {
  const name = `groom.${zone}.${control.key}`;
  const { invoke } = useCommand(name);
  const spec = groomSpec(control.key);
  const { value, inherited, overridden } = zoneValue(params, zone, control);
  return (
    <ValueRow
      name={name}
      label={spec.label}
      note={
        spec.hybridOnly && params.renderMode === "strands" ? "hybrid rendering only" : undefined
      }
      unit={spec.unit}
      value={value}
      min={control.min}
      max={control.max}
      step={spec.step}
      emphasised={overridden}
      reset={
        overridden && inherited !== null
          ? { value: inherited, label: `Match the whole head (${inherited}${spec.unit})` }
          : undefined
      }
      sync={sync}
      touched={
        touched.at(zone === "all" || !overridden ? `groom.all.${control.key}` : name) ??
        touched.at(name)
      }
      send={(next, coalesce) =>
        invoke(
          "hair.groom",
          { values: { [control.key]: next }, zone },
          { session, quiet: true, coalesce },
        )
      }
    />
  );
}

function RenderModeToggle({ params, session, touched }: GroomProps) {
  const action = useAction("hair:renderMode", session);
  return (
    <div className="relative -mx-1.5 rounded-md px-1.5 py-1.5" data-control="hair.renderMode">
      <TouchMark tick={touched.at("renderMode")} />
      <div className="relative flex items-center justify-between gap-2 text-xs">
        Rendering
        <ToggleGroup
          size="sm"
          spacing={0}
          variant="outline"
          aria-label="Strand rendering"
          disabled={action.pending}
          value={params.renderMode === null ? [] : [params.renderMode]}
          onValueChange={([next]) => {
            if (next === "strands" || next === "hybrid")
              void action.run("hair.groom", { renderMode: next });
          }}
        >
          <ToggleGroupItem value="hybrid">Hybrid</ToggleGroupItem>
          <ToggleGroupItem value="strands">Strands</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <ControlError message={action.error} />
    </div>
  );
}

function ShapeGroup({
  controls,
  ...props
}: GroomProps & { readonly controls: ReadonlyArray<GroomControl> }) {
  const [zone, setZone] = useState<Zone>("all");
  const own = overriddenZones(props.params);
  const action = useAction("hair:reset-groom", props.session);
  const { style, color } = props.params;
  return (
    <PanelGroup
      title="Shape"
      meta={zone === "all" ? "whole head" : `${zone} only, the rest follows the whole head`}
    >
      <ToggleGroup
        size="sm"
        spacing={0}
        variant="outline"
        aria-label="Part of the head"
        className="mb-1 w-full"
        value={[zone]}
        onValueChange={([next]) => {
          const picked = ZONES.find((entry) => entry.id === next);
          if (picked !== undefined) setZone(picked.id);
        }}
      >
        {ZONES.map((entry) => (
          <ToggleGroupItem key={entry.id} value={entry.id} className="flex-1">
            {entry.label}
            {own.has(entry.id) ? (
              <span
                role="img"
                aria-label="has its own values"
                className="size-1.5 rounded-full bg-tape"
              />
            ) : null}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="flex flex-col">
        {controls.map((control) => (
          <GroomRow key={`${zone}.${control.key}`} {...props} control={control} zone={zone} />
        ))}
      </div>
      {style.id !== null ? (
        <div className="flex flex-col items-start gap-1 pt-1">
          <Button
            variant="outline"
            size="sm"
            disabled={action.pending}
            onClick={() => {
              if (style.id !== null)
                void action.run("hair.set", {
                  style: style.id,
                  ...(color !== null ? { color } : {}),
                });
            }}
          >
            <RotateCcw data-icon="inline-start" />
            Reset groom to {style.name ?? style.id}
          </Button>
          <ControlError message={action.error} />
        </div>
      ) : null}
    </PanelGroup>
  );
}

export function GroomPanel(props: GroomProps) {
  return groomGroups(props.params.groom).map(({ name, controls }) =>
    name === "Shape" ? (
      <ShapeGroup key={name} {...props} controls={controls} />
    ) : (
      <FoldGroup
        key={name}
        title={name}
        defaultOpen={name === "Strands"}
        meta={controls.map((control) => groomSpec(control.key).label.toLowerCase()).join(", ")}
      >
        {name === "Strands" && props.params.renderMode !== null ? (
          <RenderModeToggle {...props} />
        ) : null}
        {controls.map((control) => (
          <GroomRow key={control.key} {...props} control={control} zone="all" />
        ))}
      </FoldGroup>
    ),
  );
}
