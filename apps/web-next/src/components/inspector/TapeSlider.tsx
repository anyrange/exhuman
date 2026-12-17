import { Slider } from "@base-ui/react/slider";
import { cn } from "~/lib/utils";
import { fillSpan, positionOf, snapTo } from "./numbers";

export interface Marker {
  readonly value: number;
  readonly label: string;
}

// Bright tape is a value someone set; muted tape is what the solver or the defaults give.
export function TapeSlider({
  label,
  value,
  min,
  max,
  step,
  bright,
  rest,
  marker,
  disabled = false,
  onChange,
  onCommit,
}: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly bright: boolean;
  readonly rest?: number | undefined;
  readonly marker?: Marker | undefined;
  readonly disabled?: boolean;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}) {
  const clamped = Math.min(max, Math.max(min, value));
  const fill = fillSpan(clamped, min, max);
  const signed = min < 0 && max > 0;
  const notch = rest ?? (signed ? 0 : undefined);
  return (
    <Slider.Root
      value={clamped}
      min={min}
      max={max}
      step={step}
      largeStep={step * 10}
      disabled={disabled}
      thumbAlignment="center"
      onValueChange={(next) => onChange(snapTo(next, step))}
      onValueCommitted={(next) => onCommit(snapTo(next, step))}
      className="w-full"
    >
      <Slider.Control className="relative flex h-5 w-full touch-none items-center select-none data-disabled:opacity-50">
        <Slider.Track className="relative h-3 w-full rounded-[3px] bg-muted ring-1 ring-border ring-inset">
          <span
            aria-hidden
            className="tape-ticks pointer-events-none absolute inset-0 text-muted-foreground/40"
          />
          <span
            aria-hidden
            className={cn(
              "absolute inset-y-0 overflow-hidden rounded-[2px]",
              bright ? "bg-tape" : "bg-tape-solved",
            )}
            style={{ left: `${fill.left}%`, width: `${fill.width}%` }}
          />
          <span
            aria-hidden
            className="tape-ticks pointer-events-none absolute inset-0 text-tape-foreground/45"
            style={{
              clipPath: `inset(0 ${100 - fill.left - fill.width}% 0 ${fill.left}%)`,
            }}
          />
          {notch !== undefined ? (
            <span
              aria-hidden
              className="pointer-events-none absolute -top-0.5 h-1.5 w-px -translate-x-1/2 bg-foreground/60"
              style={{ left: `${positionOf(notch, min, max)}%` }}
            />
          ) : null}
          {marker !== undefined ? (
            <span
              aria-hidden
              title={marker.label}
              className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 bg-fitted"
              style={{ left: `${positionOf(marker.value, min, max)}%` }}
            />
          ) : null}
          <Slider.Thumb
            aria-label={label}
            className="block h-4 w-[3px] rounded-full bg-foreground shadow-[0_0_0_1.5px_var(--card)] outline-none select-none after:absolute after:-inset-x-2 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring"
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
