import { Slider } from "@base-ui/react/slider";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import { hexToHsv, hsvToHex, parseHex, type Hsv } from "./color";
import { ControlRow, ResetButton } from "./ControlRow";
import { wrongValue } from "./problem";
import { useLiveEdit, type SendValue } from "./useLiveEdit";

export interface Swatch {
  readonly color: string;
  readonly name: string;
}

function ChannelSlider({
  label,
  value,
  max,
  track,
  onChange,
  onCommit,
}: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly track: string;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}) {
  return (
    <Slider.Root
      value={value}
      min={0}
      max={max}
      step={1}
      thumbAlignment="edge"
      onValueChange={onChange}
      onValueCommitted={onCommit}
    >
      <Slider.Control className="flex h-5 w-full touch-none items-center select-none">
        <Slider.Track
          className="h-3 w-full rounded-full ring-1 ring-border ring-inset"
          style={{ backgroundImage: track }}
        >
          <Slider.Thumb
            aria-label={label}
            className="block size-4 rounded-full border-2 border-white bg-transparent shadow-[0_0_0_1px_rgb(0_0_0/0.45),inset_0_0_0_1px_rgb(0_0_0/0.35)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}

const HUES = `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360]
  .map((hue) => `hsl(${hue} 85% 52%)`)
  .join(", ")})`;

const ramp = (from: Hsv, to: Hsv) =>
  `linear-gradient(to right, ${hsvToHex(from)}, ${hsvToHex(to)})`;

function ColorPicker({
  color,
  swatches,
  onChange,
  onCommit,
}: {
  readonly color: string;
  readonly swatches: ReadonlyArray<Swatch>;
  readonly onChange: (color: string) => void;
  readonly onCommit: (color: string) => void;
}) {
  const [held, setHeld] = useState<Hsv | undefined>(undefined);
  const hsv = held !== undefined && hsvToHex(held) === color ? held : hexToHsv(color);
  const channels = [
    { key: "h", label: "Hue", max: 359, track: HUES },
    {
      key: "s",
      label: "Saturation",
      max: 100,
      track: ramp({ ...hsv, s: 0 }, { ...hsv, s: 100 }),
    },
    { key: "v", label: "Brightness", max: 100, track: ramp({ ...hsv, v: 0 }, { ...hsv, v: 100 }) },
  ] as const;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-col gap-1">
        {channels.map(({ key, label, max, track }) => (
          <div
            key={key}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)_1.75rem] items-center gap-2"
          >
            <span className="text-2xs text-muted-foreground">{label}</span>
            <ChannelSlider
              label={label}
              value={hsv[key]}
              max={max}
              track={track}
              onChange={(value) => {
                const next = { ...hsv, [key]: value };
                setHeld(next);
                onChange(hsvToHex(next));
              }}
              onCommit={(value) => onCommit(hsvToHex({ ...hsv, [key]: value }))}
            />
            <span className="text-right font-mono text-2xs text-muted-foreground">
              {Math.round(hsv[key])}
            </span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {swatches.map((swatch) => (
          <button
            key={swatch.color}
            type="button"
            title={swatch.name}
            aria-label={swatch.name}
            aria-pressed={swatch.color === color}
            className="aspect-square rounded-sm ring-1 ring-foreground/15 ring-inset outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-foreground"
            style={{ backgroundColor: swatch.color }}
            onClick={() => onCommit(swatch.color)}
          />
        ))}
      </div>
    </div>
  );
}

export function ColorRow({
  id,
  label,
  name = label,
  value,
  unset = "unset",
  swatches,
  reset,
  disabled = false,
  touched,
  send,
}: {
  readonly id: string;
  readonly label: string;
  readonly name?: string;
  readonly value: string | null;
  readonly unset?: string;
  readonly swatches: ReadonlyArray<Swatch>;
  readonly reset?: { readonly color: string; readonly label: string } | undefined;
  readonly disabled?: boolean;
  readonly touched?: number | undefined;
  readonly send: SendValue<string>;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const edit = useLiveEdit<string | null>({
    name: id,
    value: value?.toLowerCase() ?? null,
    send: (next, coalesce) => send(next ?? "", coalesce),
  });
  const shown = edit.shown ?? undefined;
  const off = disabled || edit.problem?.unavailable === true;

  const submit = () => {
    if (draft === undefined) return;
    const color = parseHex(draft);
    setDraft(undefined);
    if (color === undefined) edit.setProblem(wrongValue("Use a #RRGGBB color"));
    else if (color !== shown) edit.commit(color);
  };

  return (
    <ControlRow
      id={id}
      label={label}
      htmlFor={`${id}-value`}
      problem={edit.problem}
      touched={touched}
      action={
        reset !== undefined && shown !== undefined && reset.color.toLowerCase() !== shown ? (
          <ResetButton label={reset.label} run={() => edit.commit(reset.color.toLowerCase())} />
        ) : undefined
      }
    >
      <div className="col-span-2 flex h-5.5 items-center gap-1 rounded-sm border border-border/60 bg-background/70 p-0.5 group-hover/row:border-border has-focus-visible:border-ring has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-disabled:opacity-50 has-aria-invalid:border-destructive">
        <Popover>
          <PopoverTrigger
            disabled={off}
            aria-label={`Pick ${name.toLowerCase()}`}
            className={cn(
              "h-full min-w-0 flex-1 rounded-[2px] ring-1 ring-foreground/20 outline-none ring-inset",
              shown === undefined &&
                "bg-[linear-gradient(to_top_right,transparent_47%,var(--muted-foreground)_47%_53%,transparent_53%)]",
            )}
            style={shown === undefined ? undefined : { backgroundColor: shown }}
          />
          <PopoverContent side="right" align="start" sideOffset={48} aria-label={name}>
            <ColorPicker
              color={shown ?? "#808080"}
              swatches={swatches}
              onChange={edit.change}
              onCommit={edit.commit}
            />
          </PopoverContent>
        </Popover>
        <input
          id={`${id}-value`}
          aria-label={`${name} hex`}
          spellCheck={false}
          autoComplete="off"
          disabled={off}
          placeholder={unset}
          aria-invalid={(edit.problem !== undefined && !edit.problem.unavailable) || undefined}
          className="w-15 shrink-0 bg-transparent px-1 text-right font-mono text-2xs outline-none placeholder:text-muted-foreground"
          value={draft ?? shown ?? ""}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            edit.setProblem(undefined);
          }}
          onBlur={submit}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit();
            if (event.key === "Escape") {
              setDraft(undefined);
              edit.setProblem(undefined);
            }
          }}
        />
      </div>
    </ControlRow>
  );
}
