import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useCommand } from "~/hooks/useCommand";
import { PanelGroup } from "~/shell/SectionPanel";
import type { DetailControl, DetailRegion, MuscleDefinition } from "./params";
import { TapeSlider } from "./TapeSlider";
import { useLiveEdit } from "./useLiveEdit";

type Side = "both" | "left" | "right";

const valueOn = (control: DetailControl, side: Side) =>
  (side === "right" ? control.right : control.left) ?? 0;

function DetailRow({
  control,
  side,
  region,
  session,
}: {
  readonly control: DetailControl;
  readonly side: Side;
  readonly region: "breasts" | "glutes";
  readonly session: string;
}) {
  const { invoke } = useCommand(`detail:${region}:${control.key}`);
  const [local, setLocal] = useState<number | undefined>(undefined);
  const live = useLiveEdit(
    async (value, gesture) => {
      await invoke(
        "body.detail",
        { region, values: { [control.key]: value }, side },
        { session, coalesce: `detail.${region}.${control.key}.${gesture}` },
      );
    },
    () => setLocal(undefined),
  );
  const shown = local ?? valueOn(control, side);
  const split = control.left !== control.right && side === "both";
  return (
    <div className="flex flex-col gap-1 py-1">
      <div className="flex items-center justify-between text-xs">
        <span>{control.label}</span>
        <span className="font-mono text-2xs text-muted-foreground">
          {split
            ? `L ${control.left ?? 0} R ${control.right ?? 0}`
            : `${Math.round(shown)}${control.unit}`}
        </span>
      </div>
      <TapeSlider
        label={`${region} ${control.label}`}
        value={shown}
        min={control.min}
        max={control.max}
        step={1}
        pinned
        onChange={(value) => {
          setLocal(value);
          live.change(value);
        }}
        onCommit={(value) => {
          setLocal(value);
          live.commit(value);
        }}
      />
    </div>
  );
}

export function DetailRegionPanel({
  title,
  region,
  detail,
  session,
}: {
  readonly title: string;
  readonly region: "breasts" | "glutes";
  readonly detail: DetailRegion;
  readonly session: string;
}) {
  const [side, setSide] = useState<Side>("both");
  return (
    <PanelGroup
      title={title}
      meta={
        <ToggleGroup
          size="sm"
          spacing={0}
          variant="outline"
          className="ml-1 inline-flex align-middle"
          value={[side]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "both" || value === "left" || value === "right") setSide(value);
          }}
        >
          <ToggleGroupItem value="both" className="h-5 px-1.5 text-2xs">
            Both
          </ToggleGroupItem>
          <ToggleGroupItem value="left" className="h-5 px-1.5 text-2xs">
            Left
          </ToggleGroupItem>
          <ToggleGroupItem value="right" className="h-5 px-1.5 text-2xs">
            Right
          </ToggleGroupItem>
        </ToggleGroup>
      }
    >
      {detail.controls.map((control) => (
        <DetailRow
          key={control.key}
          control={control}
          side={side}
          region={region}
          session={session}
        />
      ))}
    </PanelGroup>
  );
}

export function MuscleDefinitionPanel({ definition }: { readonly definition: MuscleDefinition }) {
  return (
    <PanelGroup title="Muscle definition" meta={definition.available ? undefined : "unavailable"}>
      <div className="flex flex-col gap-1.5">
        <TapeSlider
          label="Muscle definition"
          value={definition.value ?? definition.min}
          min={definition.min}
          max={definition.max}
          step={1}
          pinned={false}
          disabled={!definition.available}
          onChange={() => undefined}
          onCommit={() => undefined}
        />
        {definition.reason !== undefined ? (
          <p className="text-2xs leading-snug text-muted-foreground">{definition.reason}</p>
        ) : null}
      </div>
    </PanelGroup>
  );
}
