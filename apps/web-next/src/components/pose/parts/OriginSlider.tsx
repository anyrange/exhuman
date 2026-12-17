import { Slider } from "@base-ui/react/slider";
import { snap } from "~/components/body/TapeSlider";
import { cn } from "~/lib/utils";

export interface OriginSliderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly disabled?: boolean;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}

const percent = (value: number, min: number, max: number) =>
  max === min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

export const fillSpan = (value: number, min: number, max: number) => {
  const origin = percent(Math.min(max, Math.max(min, 0)), min, max);
  const at = percent(value, min, max);
  return { left: Math.min(origin, at), width: Math.abs(at - origin) };
};

const ticks = (color: string) => ({
  backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to right, ${color} 1px, transparent 1px)`,
  backgroundSize: "2.5% 30%, 12.5% 60%",
  backgroundPosition: "left bottom, left bottom",
  backgroundRepeat: "repeat-x, repeat-x",
});

const TICKS = ticks("color-mix(in oklab, var(--muted-foreground) 45%, transparent)");

// Fills from zero instead of from the left end, so a signed value reads as a
// distance and direction. The notch marks the default.
export function OriginSlider({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  disabled = false,
  onChange,
  onCommit,
}: OriginSliderProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const fill = fillSpan(clamped, min, max);
  const changed = Math.abs(value - defaultValue) >= step / 2;
  return (
    <Slider.Root
      aria-label={label}
      value={clamped}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      thumbAlignment="center"
      onValueChange={(next) => onChange(snap(next, step))}
      onValueCommitted={(next) => onCommit(snap(next, step))}
      className="w-full"
    >
      <Slider.Control className="relative flex h-5 w-full touch-none items-center select-none data-disabled:opacity-50">
        <Slider.Track className="relative h-3.5 w-full overflow-hidden rounded-[3px] bg-muted ring-1 ring-border ring-inset">
          <span
            aria-hidden
            className={cn("absolute inset-y-0", changed ? "bg-tape" : "bg-tape-solved")}
            style={{ left: `${fill.left}%`, width: `${fill.width}%` }}
          />
          <span aria-hidden className="pointer-events-none absolute inset-0" style={TICKS} />
          <span
            aria-hidden
            className="absolute top-0 h-1.5 w-px -translate-x-1/2 bg-foreground/70"
            style={{ left: `${percent(defaultValue, min, max)}%` }}
          />
        </Slider.Track>
        <Slider.Thumb className="block h-5 w-[3px] rounded-full bg-foreground shadow-[0_0_0_2px_var(--card)] outline-none select-none after:absolute after:-inset-x-2 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring data-dragging:w-1" />
      </Slider.Control>
    </Slider.Root>
  );
}
