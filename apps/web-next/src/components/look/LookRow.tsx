import { Dices } from "lucide-react";
import { memo } from "react";
import { ColorField } from "~/components/face/controls/ColorField";
import { ControlRow } from "~/components/face/controls/ControlRow";
import { NumberField } from "~/components/face/controls/NumberField";
import { formatNumber, humanize } from "~/components/face/controls/numbers";
import { OptionGrid } from "~/components/face/controls/OptionGrid";
import type { Values } from "~/components/face/controls/touched";
import { useAction, useControl } from "~/components/face/controls/useControl";
import { ValueSlider } from "~/components/face/controls/ValueSlider";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { FOUNDATION_COLUMNS, FOUNDATION_SHADES, foundationColor } from "./foundation";
import {
  lookEdit,
  revertLook,
  sameLookControl,
  type ChoiceControl,
  type ColorControl,
  type LookControl,
  type RangeControl,
  type ToggleControl,
} from "./model";

interface RowProps<C extends LookControl> {
  readonly control: C;
  readonly session: string;
  readonly baselines: Values | undefined;
  readonly touchedSeq: number | undefined;
}

const fieldId = (control: LookControl) => `look-${control.id.replace(/[^a-zA-Z0-9]/g, "-")}`;

const useRevert = ({ control, session, baselines }: RowProps<LookControl>) => {
  const baseline = baselines?.[control.id];
  const { run, error } = useAction(`look:${control.id}:revert`, session);
  const shown =
    typeof baseline === "number" && "step" in control
      ? formatNumber(baseline, control.step)
      : String(baseline);
  const revert = revertLook([control], baselines);
  return {
    error,
    reset:
      revert === undefined
        ? undefined
        : {
            label: `Put ${control.label} back to ${shown}`,
            run: () => void run(revert),
          },
  };
};

function RangeRow(props: RowProps<RangeControl>) {
  const { control, session, touchedSeq } = props;
  const edit = useControl({
    site: `look:${control.id}`,
    session,
    params: "look.params",
    value: control.value,
    toCall: (value: number) => lookEdit(control.target, value),
  });
  const { reset, error } = useRevert(props);
  const id = fieldId(control);
  const name = control.tab === "makeup" ? `${control.group} ${control.label}` : control.label;
  return (
    <ControlRow
      id={control.id}
      label={<label htmlFor={id}>{control.label}</label>}
      error={edit.error ?? error}
      touchedSeq={touchedSeq}
      reset={reset}
    >
      {control._tag === "Seed" ? (
        <div className="flex justify-end">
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
        </div>
      ) : (
        <ValueSlider
          label={name}
          value={edit.shown}
          min={control.min}
          max={control.max}
          step={control.step}
          onChange={edit.change}
          onCommit={edit.commit}
        />
      )}
      <NumberField
        id={id}
        value={edit.shown}
        step={control.step}
        unit={control.unit}
        invalid={edit.error !== undefined}
        strong
        onSubmit={edit.commit}
        onProblem={edit.setError}
      />
    </ControlRow>
  );
}

function ColorRow(props: RowProps<ColorControl>) {
  const { control, session, touchedSeq } = props;
  const edit = useControl({
    site: `look:${control.id}`,
    session,
    params: "look.params",
    value: control.value,
    toCall: (value: string) => lookEdit(control.target, value),
  });
  const { reset, error } = useRevert(props);
  const id = fieldId(control);
  return (
    <ControlRow
      id={control.id}
      label={<label htmlFor={id}>{control.label}</label>}
      error={edit.error ?? error}
      touchedSeq={touchedSeq}
      reset={reset}
    >
      <ColorField
        id={id}
        label={control.tab === "makeup" ? `${control.group} ${control.label}` : control.label}
        value={edit.shown}
        invalid={edit.error !== undefined}
        className="col-span-2"
        onChange={edit.change}
        onCommit={edit.commit}
        onProblem={edit.setError}
      />
    </ControlRow>
  );
}

function ToggleRow({ control, session, touchedSeq }: RowProps<ToggleControl>) {
  const { run, error } = useAction(`look:${control.id}`, session);
  const id = fieldId(control);
  return (
    <ControlRow
      id={control.id}
      label={<label htmlFor={id}>{control.label}</label>}
      error={error}
      touchedSeq={touchedSeq}
    >
      <div className="col-span-2 flex justify-end">
        <Switch
          id={id}
          aria-label={`${control.group} ${control.label}`}
          checked={control.value}
          onCheckedChange={(checked) => void run(lookEdit(control.target, checked))}
        />
      </div>
    </ControlRow>
  );
}

function Flash({ seq }: { readonly seq: number | undefined }) {
  return seq === undefined ? null : (
    <span
      key={seq}
      aria-hidden
      className="pointer-events-none absolute inset-0 animate-touched rounded-md"
    />
  );
}

function ChoiceRow({ control, session, touchedSeq }: RowProps<ChoiceControl>) {
  const { run, error } = useAction(`look:${control.id}`, session);
  return (
    <div className="relative -mx-1.5 px-1.5 py-1" data-control={control.id}>
      <Flash seq={touchedSeq} />
      <OptionGrid
        label={`${control.group} style`}
        options={control.options.map((id) => ({ id, name: humanize(id), label: humanize(id) }))}
        selected={control.options.find((id) => id === control.value)}
        error={error}
        onPick={(value) => void run(lookEdit(control.target, value))}
      />
    </div>
  );
}

function ShadeRow({
  control,
  session,
  touchedSeq,
  tone,
}: RowProps<RangeControl> & { readonly tone: string }) {
  const { run, error } = useAction(`look:${control.id}`, session);
  const selected = control.overridden === true || control.value < 0 ? undefined : control.value;
  return (
    <div className="relative -mx-1.5 flex flex-col gap-1 px-1.5 py-1" data-control={control.id}>
      <Flash seq={touchedSeq} />
      <div className="relative flex items-baseline justify-between text-xs">
        <span>{control.label}</span>
        <span className="font-mono text-2xs text-muted-foreground">
          {selected === undefined ? "custom color" : `${selected} of ${control.max}`}
        </span>
      </div>
      <div
        role="group"
        aria-label={`${control.group} shade, lighter to darker across, richer to softer down`}
        className="relative grid gap-px overflow-hidden rounded-sm"
        style={{ gridTemplateColumns: `repeat(${FOUNDATION_COLUMNS}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: FOUNDATION_SHADES }, (_, shade) => (
          <button
            key={shade}
            type="button"
            aria-label={`Shade ${shade}`}
            aria-pressed={shade === selected}
            title={`Shade ${shade}`}
            onClick={() => void run(lookEdit(control.target, shade))}
            className={cn(
              "h-4 outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring",
              shade === selected &&
                "z-10 shadow-[inset_0_0_0_1.5px_var(--card),0_0_0_2px_var(--foreground)]",
            )}
            style={{ backgroundColor: foundationColor(tone, shade) }}
          />
        ))}
      </div>
      {error !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface LookRowProps extends RowProps<LookControl> {
  readonly tone: string;
}

function LookRowView({ control, tone, ...rest }: LookRowProps) {
  switch (control._tag) {
    case "Range":
    case "Seed":
      return <RangeRow control={control} {...rest} />;
    case "Shade":
      return <ShadeRow control={control} tone={tone} {...rest} />;
    case "Color":
      return <ColorRow control={control} {...rest} />;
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
    a.session === b.session &&
    a.baselines === b.baselines &&
    a.touchedSeq === b.touchedSeq &&
    (a.tone === b.tone || a.control._tag !== "Shade"),
);
