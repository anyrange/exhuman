import { useState } from "react";
import { cn } from "~/lib/utils";
import { formatNumber, parseNumber } from "./numbers";
import { wrongValue, type Problem } from "./problem";

export function NumberField({
  id,
  label,
  value,
  step,
  decimals,
  unit = "",
  empty = "mixed",
  disabled = false,
  invalid,
  strong = false,
  onSubmit,
  onProblem,
}: {
  readonly id: string;
  readonly label?: string | undefined;
  readonly value: number | undefined;
  readonly step: number;
  readonly decimals?: number | undefined;
  readonly unit?: string | undefined;
  readonly empty?: string;
  readonly disabled?: boolean;
  readonly invalid: boolean;
  readonly strong?: boolean;
  readonly onSubmit: (value: number) => void;
  readonly onProblem: (problem: Problem | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const submit = () => {
    if (draft === undefined) return;
    const next = parseNumber(draft);
    setDraft(undefined);
    if (next === undefined) onProblem(wrongValue("Enter a number"));
    else if (next !== value) onSubmit(next);
  };
  return (
    <div className="flex h-5 w-full items-center rounded-sm border border-border/60 bg-background/70 group-hover/row:border-border has-focus-visible:border-ring has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-disabled:opacity-50 has-aria-invalid:border-destructive">
      <input
        id={id}
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        placeholder={value === undefined ? empty : undefined}
        className={cn(
          "w-full min-w-0 bg-transparent px-1 text-right font-mono text-2xs outline-none placeholder:text-muted-foreground",
          !strong && "text-muted-foreground focus:text-foreground",
        )}
        value={draft ?? (value === undefined ? "" : formatNumber(value, step, decimals))}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setDraft(event.target.value);
          onProblem(undefined);
        }}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
          if (event.key === "Escape") {
            setDraft(undefined);
            onProblem(undefined);
          }
        }}
      />
      {unit !== "" ? (
        <span className="shrink-0 pr-1 font-mono text-[0.625rem] text-muted-foreground">
          {unit}
        </span>
      ) : null}
    </div>
  );
}
