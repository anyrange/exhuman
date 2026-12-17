import { Slider } from "@base-ui/react/slider";
import { cn } from "~/lib/utils";
import { snapTo } from "./numbers";

const percent = (value: number, min: number, max: number) =>
  max === min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

export function ValueSlider({
  label,
  value,
  min,
  max,
  step,
  marker,
  onChange,
  onCommit,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly marker?: { readonly value: number; readonly label: string } | undefined;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}) {
  const clamped = Math.min(max, Math.max(min, value));
  const origin = min < 0 && max > 0 ? 0 : min;
  const from = percent(origin, min, max);
  const to = percent(clamped, min, max);
  return (
    <Slider.Root
      aria-label={label}
      value={clamped}
      min={min}
      max={max}
      step={step}
      largeStep={step * 10}
      thumbAlignment="center"
      onValueChange={(next) => onChange(snapTo(next, step))}
      onValueCommitted={(next) => onCommit(snapTo(next, step))}
      className="w-full"
    >
      <Slider.Control className="relative flex h-5 w-full touch-none items-center select-none">
        <Slider.Track className="relative h-2 w-full rounded-[2px] bg-muted ring-1 ring-border ring-inset">
          <span
            aria-hidden
            className="absolute inset-y-0 rounded-[1px] bg-tape"
            style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }}
          />
          {origin !== min ? (
            <span
              aria-hidden
              className="absolute -inset-y-0.5 w-px bg-muted-foreground/50"
              style={{ left: `${from}%` }}
            />
          ) : null}
          {marker !== undefined ? (
            <span
              aria-hidden
              title={marker.label}
              className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-fitted"
              style={{ left: `${percent(marker.value, min, max)}%` }}
            />
          ) : null}
          <Slider.Thumb
            className={cn(
              "block h-3.5 w-[3px] rounded-full bg-foreground shadow-[0_0_0_1.5px_var(--card)] outline-none select-none",
              "after:absolute after:-inset-x-2 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring",
            )}
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
