import { Slider } from "@base-ui/react/slider";
import { useId, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { cn } from "~/lib/utils";
import { hexToHsv, hexToInt, hsvToHex, intToHex, parseHex, type Hsv } from "./color";
import { ControlError, TouchMark } from "./TouchMark";
import { useConfirmedValue, type SendValue, type Sync } from "./useConfirmedValue";
import { ResetButton } from "./ValueRow";

export interface Swatch {
  readonly color: string;
  readonly name: string;
}

export type SendColor = (color: string, coalesce: string | undefined) => ReturnType<SendValue>;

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

export function ColorField({
  name,
  label,
  value,
  unset = "unset",
  swatches,
  reset,
  sync,
  touched,
  send,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string | null;
  readonly unset?: string;
  readonly swatches: ReadonlyArray<Swatch>;
  readonly reset?: { readonly color: string; readonly label: string } | undefined;
  readonly sync: Sync;
  readonly touched: number | undefined;
  readonly send: SendColor;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const edit = useConfirmedValue({
    name,
    value: value === null ? null : hexToInt(value),
    sync,
    send: (next, coalesce) => send(intToHex(next), coalesce),
  });
  const shown = edit.shown === null ? undefined : intToHex(edit.shown);

  const submitDraft = () => {
    if (draft === undefined) return;
    const color = parseHex(draft);
    if (color === undefined) {
      setDraft(undefined);
      edit.setError("Use a #RRGGBB color");
      return;
    }
    setDraft(undefined);
    if (color !== value?.toLowerCase()) edit.set(hexToInt(color));
  };

  return (
    <div
      className="relative -mx-1.5 flex flex-col gap-1 rounded-md px-1.5 py-1.5"
      data-control={name}
    >
      <TouchMark tick={touched} />
      <div className="relative flex items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 flex-1 truncate text-xs">
          {label}
        </label>
        {reset !== undefined && value !== null && reset.color !== value ? (
          <ResetButton label={reset.label} onReset={() => edit.set(hexToInt(reset.color))} />
        ) : null}
        <div className="flex h-6 items-center rounded-sm border bg-background has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-aria-invalid:border-destructive">
          <Popover>
            <PopoverTrigger
              aria-label={`Pick ${label.toLowerCase()}`}
              className={cn(
                "ml-[3px] h-4 w-7 shrink-0 rounded-[2px] ring-1 ring-foreground/20 outline-none ring-inset",
                shown === undefined &&
                  "bg-[linear-gradient(to_top_right,transparent_47%,var(--muted-foreground)_47%_53%,transparent_53%)]",
              )}
              style={shown === undefined ? undefined : { backgroundColor: shown }}
            />
            <PopoverContent side="right" align="start" sideOffset={12} aria-label={label}>
              <ColorPicker
                color={shown ?? "#808080"}
                swatches={swatches}
                onChange={(color) => edit.change(hexToInt(color))}
                onCommit={(color) => edit.commit(hexToInt(color))}
              />
            </PopoverContent>
          </Popover>
          <input
            id={id}
            spellCheck={false}
            autoComplete="off"
            placeholder={unset}
            aria-invalid={edit.error !== undefined || undefined}
            className="w-19 bg-transparent px-1.5 text-right font-mono text-2xs outline-none"
            value={draft ?? shown ?? ""}
            onChange={(event) => {
              setDraft(event.target.value);
              edit.setError(undefined);
            }}
            onBlur={submitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") {
                setDraft(undefined);
                edit.setError(undefined);
              }
            }}
          />
        </div>
      </div>
      <ControlError message={edit.error} />
    </div>
  );
}
