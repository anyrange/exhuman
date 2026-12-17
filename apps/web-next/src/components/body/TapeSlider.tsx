import { Slider } from "@base-ui/react/slider";
import { cn } from "~/lib/utils";

export interface TapeSliderProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly fitted?: number | undefined;
  readonly pinned: boolean;
  readonly disabled?: boolean;
  readonly onChange: (value: number) => void;
  readonly onCommit: (value: number) => void;
}

const percent = (value: number, min: number, max: number) =>
  max === min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));

export const snap = (value: number, step: number) => {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number((Math.round(value / step) * step).toFixed(decimals));
};

const tickLayer = (color: string) => ({
  backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to right, ${color} 1px, transparent 1px)`,
  backgroundSize: "2.5% 30%, 12.5% 60%",
  backgroundPosition: "left bottom, left bottom",
  backgroundRepeat: "repeat-x, repeat-x",
});

const MUTED_TICKS = tickLayer("color-mix(in oklab, var(--muted-foreground) 40%, transparent)");
const TAPE_TICKS = tickLayer("color-mix(in oklab, var(--tape-foreground) 50%, transparent)");

export function TapeSlider({
  label,
  value,
  min,
  max,
  step,
  fitted,
  pinned,
  disabled = false,
  onChange,
  onCommit,
}: TapeSliderProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const filled = percent(clamped, min, max);
  const showFitted = pinned && fitted !== undefined && Math.abs(fitted - value) >= step / 2;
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
      <Slider.Control className="group/tape relative flex h-5 w-full touch-none items-center select-none data-disabled:opacity-50">
        <Slider.Track className="relative h-3.5 w-full overflow-hidden rounded-[3px] bg-muted ring-1 ring-border ring-inset">
          <Slider.Indicator className={cn("h-full", pinned ? "bg-tape" : "bg-tape-solved")} />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ ...TAPE_TICKS, clipPath: `inset(0 ${100 - filled}% 0 0)` }}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ ...MUTED_TICKS, clipPath: `inset(0 0 0 ${filled}%)` }}
          />
          {showFitted ? (
            <span
              aria-hidden
              title={`Solver reached ${fitted}`}
              className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-fitted"
              style={{ left: `${percent(fitted, min, max)}%` }}
            />
          ) : null}
        </Slider.Track>
        <Slider.Thumb className="block h-5 w-[3px] rounded-full bg-foreground shadow-[0_0_0_2px_var(--card)] outline-none select-none after:absolute after:-inset-x-2 after:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ring data-dragging:w-1" />
      </Slider.Control>
    </Slider.Root>
  );
}
