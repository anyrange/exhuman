import { RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { decimalsFor } from "~/components/body/params";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { ProblemText, Touched } from "./Feedback";
import { OriginSlider } from "./OriginSlider";
import { useLiveValue, type SendValue } from "./useLiveValue";

export interface ValueRowProps {
  readonly id: string;
  readonly label: string;
  readonly name?: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
  readonly defaultValue: number;
  readonly note?: string | undefined;
  readonly disabled?: boolean;
  readonly touchedSeq: number | undefined;
  readonly adornment?: (value: number) => ReactNode;
  readonly send: SendValue<number>;
}

export const formatNumber = (value: number, step: number) => value.toFixed(decimalsFor(step));

export function ValueRow({
  id,
  label,
  name = label,
  value,
  min,
  max,
  step,
  unit,
  defaultValue,
  note,
  disabled = false,
  touchedSeq,
  adornment,
  send,
}: ValueRowProps) {
  const live = useLiveValue(value, send);
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const off = disabled || live.problem?.unavailable === true;
  const changed = Math.abs(value - defaultValue) >= step / 2;

  const submitDraft = () => {
    if (draft === undefined) return;
    const next = Number(draft.replace(",", "."));
    setDraft(undefined);
    if (draft.trim() === "" || !Number.isFinite(next)) {
      live.setProblem({ message: "Enter a number", unavailable: false });
      return;
    }
    if (next !== value) live.submit(next);
  };

  return (
    <div
      className="group/row relative -mx-1.5 flex flex-col gap-0.5 rounded-md px-1.5 py-1"
      data-control={id}
    >
      <Touched seq={touchedSeq} />
      <div className="relative flex items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 truncate text-xs">
          {label}
        </label>
        {adornment?.(live.shown)}
        {note !== undefined ? (
          <span className="min-w-0 truncate font-mono text-2xs text-muted-foreground">{note}</span>
        ) : null}
        <span className="flex-1" />
        {changed && !off ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Reset ${name}`}
                  onClick={() => live.submit(defaultValue)}
                />
              }
            >
              <RotateCcw />
            </TooltipTrigger>
            <TooltipContent>
              Reset to {formatNumber(defaultValue, step)}
              {unit}
            </TooltipContent>
          </Tooltip>
        ) : null}
        <div className="flex h-6 shrink-0 items-center rounded-sm border bg-background has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-disabled:opacity-50 has-aria-invalid:border-destructive">
          <input
            id={id}
            inputMode="decimal"
            disabled={off}
            aria-label={`${name} value`}
            aria-invalid={(live.problem !== undefined && !live.problem.unavailable) || undefined}
            className="w-12 bg-transparent px-1.5 text-right font-mono text-2xs outline-none"
            value={draft ?? formatNumber(live.shown, step)}
            onChange={(event) => {
              setDraft(event.target.value);
              live.setProblem(undefined);
            }}
            onBlur={submitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") setDraft(undefined);
            }}
          />
          <span className="w-5 pr-1.5 text-right font-mono text-2xs text-muted-foreground">
            {unit}
          </span>
        </div>
      </div>
      <OriginSlider
        label={name}
        value={live.shown}
        min={min}
        max={max}
        step={step}
        defaultValue={defaultValue}
        disabled={off}
        onChange={live.change}
        onCommit={live.commit}
      />
      <ProblemText problem={live.problem} />
    </div>
  );
}
