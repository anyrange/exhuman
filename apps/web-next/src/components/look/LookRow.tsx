import { Dices } from "lucide-react";
import { memo } from "react";
import { useSend } from "~/components/inspector/calls";
import { ColorRow, type Swatch } from "~/components/inspector/ColorRow";
import { ControlRow, ResetButton } from "~/components/inspector/ControlRow";
import { ProblemText, TouchFlash } from "~/components/inspector/Feedback";
import { NumberField } from "~/components/inspector/NumberField";
import { formatNumber, humanize } from "~/components/inspector/numbers";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import type { Values } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { useLiveEdit } from "~/components/inspector/useLiveEdit";
import { ValueRow } from "~/components/inspector/ValueRow";
import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import { FOUNDATION_COLUMNS, FOUNDATION_SHADES, foundationColor } from "./foundation";
import {
  lookEdit,
  revertLook,
  sameLookControl,
  wasEdited,
  type ChoiceControl,
  type ColorControl,
  type LookControl,
  type RangeControl,
  type ToggleControl,
} from "./model";

interface RowProps<C extends LookControl> {
  readonly control: C;
  readonly baselines: Values | undefined;
  readonly touched: number | undefined;
}

const nameOf = (control: LookControl) =>
  control.tab === "makeup" ? `${control.group} ${control.label.toLowerCase()}` : control.label;

const backTo = (name: string, value: string) => `Put ${name} back to ${value}`;

function RangeRow({ control, baselines, touched }: RowProps<RangeControl>) {
  const send = useSend(control.id);
  const baseline = baselines?.[control.id];
  const name = nameOf(control);
  return (
    <ValueRow
      id={control.id}
      label={control.label}
      name={name}
      value={control.value}
      min={control.min}
      max={control.max}
      step={control.step}
      unit={control.unit}
      rest={
        typeof baseline === "number"
          ? {
              value: baseline,
              label: backTo(name, `${formatNumber(baseline, control.step)}${control.unit}`),
            }
          : undefined
      }
      touched={touched}
      send={(value, coalesce) => send(lookEdit(control.target, value), coalesce)}
    />
  );
}

function SeedRow({ control, baselines, touched }: RowProps<RangeControl>) {
  const send = useSend(control.id);
  const edit = useLiveEdit<number>({
    name: control.id,
    value: control.value,
    send: (value, coalesce) => send(lookEdit(control.target, value), coalesce),
  });
  const baseline = baselines?.[control.id];
  const name = nameOf(control);
  const edited = typeof baseline === "number" && baseline !== edit.shown;
  return (
    <ControlRow
      id={control.id}
      label={control.label}
      htmlFor={`${control.id}-value`}
      problem={edit.problem}
      touched={touched}
      action={
        edited ? (
          <ResetButton label={backTo(name, String(baseline))} run={() => edit.commit(baseline)} />
        ) : undefined
      }
    >
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          edit.commit(control.min + Math.floor(Math.random() * (control.max - control.min + 1)))
        }
      >
        <Dices data-icon="inline-start" />
        New pattern
      </Button>
      <NumberField
        id={`${control.id}-value`}
        label={`${name} value`}
        value={edit.shown}
        step={control.step}
        unit={control.unit}
        invalid={edit.problem !== undefined && !edit.problem.unavailable}
        strong={edited}
        onSubmit={edit.commit}
        onProblem={edit.setProblem}
      />
    </ControlRow>
  );
}

const EYE_COLORS: ReadonlyArray<Swatch> = [
  { color: "#3b2417", name: "Dark brown" },
  { color: "#6b4a2c", name: "Brown" },
  { color: "#8a6a3b", name: "Hazel" },
  { color: "#5d6b3c", name: "Green" },
  { color: "#4c7a8c", name: "Blue-green" },
  { color: "#5b86ad", name: "Blue" },
  { color: "#8b98a3", name: "Grey" },
  { color: "#b98445", name: "Amber" },
];

const MAKEUP_COLORS: ReadonlyArray<Swatch> = [
  { color: "#e3a59a", name: "Nude" },
  { color: "#d9737a", name: "Rose" },
  { color: "#c2415a", name: "Berry" },
  { color: "#b3202c", name: "Red" },
  { color: "#7a2136", name: "Wine" },
  { color: "#8c5a44", name: "Brown" },
  { color: "#5b4a66", name: "Plum" },
  { color: "#1b1718", name: "Black" },
];

const NO_SWATCHES: ReadonlyArray<Swatch> = [];

const SWATCHES = { skin: NO_SWATCHES, eyes: EYE_COLORS, makeup: MAKEUP_COLORS };

// Putting a foundation color back can need its shade as well, so the reset sends the whole revert.
function LookColorRow({ control, baselines, touched }: RowProps<ColorControl>) {
  const send = useSend(control.id);
  const baseline = baselines?.[control.id];
  const name = nameOf(control);
  const revert = revertLook([control], baselines);
  return (
    <ColorRow
      id={control.id}
      label={control.label}
      name={name}
      value={control.value}
      swatches={SWATCHES[control.tab]}
      reset={
        typeof baseline === "string" && wasEdited(control, baselines)
          ? { color: baseline, label: backTo(name, baseline) }
          : undefined
      }
      touched={touched}
      send={(value, coalesce) =>
        send(
          revert !== undefined && value === String(baseline).toLowerCase()
            ? revert
            : lookEdit(control.target, value),
          coalesce,
        )
      }
    />
  );
}

function ToggleRow({ control, touched }: RowProps<ToggleControl>) {
  const action = useAction(control.id);
  return (
    <SwitchRow
      id={control.id}
      label={control.label}
      name={nameOf(control)}
      checked={control.value}
      disabled={action.pending !== undefined}
      problem={action.problem}
      touched={touched}
      onChange={(checked) => void action.run(lookEdit(control.target, checked))}
    />
  );
}

function ChoiceRow({ control, touched }: RowProps<ChoiceControl>) {
  const action = useAction(control.id);
  return (
    <OptionGrid
      id={control.id}
      label={`${control.group} style`}
      options={control.options.map((id) => ({ id, label: humanize(id) }))}
      value={control.options.find((id) => id === control.value)}
      pending={action.pending}
      problem={action.problem}
      touched={touched}
      onSelect={(value) => void action.run(lookEdit(control.target, value), value)}
    />
  );
}

function ShadeRow({ control, touched, tone }: RowProps<RangeControl> & { readonly tone: string }) {
  const action = useAction(control.id);
  const selected = control.overridden === true || control.value < 0 ? undefined : control.value;
  return (
    <div className="relative flex flex-col" data-control={control.id}>
      <TouchFlash seq={touched} />
      <div className="relative flex min-h-6 items-center justify-between text-xs">
        <span>{control.label}</span>
        <span className="font-mono text-2xs text-muted-foreground">
          {selected === undefined ? "custom color" : `${selected} of ${control.max}`}
        </span>
      </div>
      <div
        role="group"
        aria-label={`${control.group} shade, lighter to darker across, richer to softer down`}
        className="relative mb-1 grid gap-px overflow-hidden rounded-sm"
        style={{ gridTemplateColumns: `repeat(${FOUNDATION_COLUMNS}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: FOUNDATION_SHADES }, (_, shade) => (
          <button
            key={shade}
            type="button"
            aria-label={`Shade ${shade}`}
            aria-pressed={shade === selected}
            title={`Shade ${shade}`}
            disabled={action.problem?.unavailable === true}
            onClick={() => void action.run(lookEdit(control.target, shade), String(shade))}
            className={cn(
              "h-4 outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring",
              shade === selected &&
                "z-10 shadow-[inset_0_0_0_1.5px_var(--card),0_0_0_2px_var(--foreground)]",
            )}
            style={{ backgroundColor: foundationColor(tone, shade) }}
          />
        ))}
      </div>
      <ProblemText problem={action.problem} />
    </div>
  );
}

interface LookRowProps extends RowProps<LookControl> {
  readonly tone: string;
}

function LookRowView({ control, tone, ...rest }: LookRowProps) {
  switch (control._tag) {
    case "Range":
      return <RangeRow control={control} {...rest} />;
    case "Seed":
      return <SeedRow control={control} {...rest} />;
    case "Shade":
      return <ShadeRow control={control} tone={tone} {...rest} />;
    case "Color":
      return <LookColorRow control={control} {...rest} />;
    case "Toggle":
      return <ToggleRow control={control} {...rest} />;
    case "Choice":
      return <ChoiceRow control={control} {...rest} />;
  }
}

export const LookRow = memo(
  LookRowView,
  (a, b) =>
    sameLookControl(a.control, b.control) &&
    a.baselines === b.baselines &&
    a.touched === b.touched &&
    (a.tone === b.tone || a.control._tag !== "Shade"),
);
