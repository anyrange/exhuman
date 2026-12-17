import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export interface Choice {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
}

const COLUMNS = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
} as const;

// `value` is what the daemon confirmed. A choice that was sent but not yet
// confirmed is outlined, never filled.
export function ChoiceGrid({
  label,
  choices,
  value,
  pending,
  columns,
  disabled = false,
  invalid = false,
  align = "center",
  picture,
  onSelect,
}: {
  readonly label: string;
  readonly choices: ReadonlyArray<Choice>;
  readonly value: string | undefined;
  readonly pending?: string | undefined;
  readonly columns: keyof typeof COLUMNS;
  readonly disabled?: boolean;
  readonly invalid?: boolean;
  readonly align?: "center" | "start";
  readonly picture?: (id: string) => ReactNode;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === "string") onSelect(next);
      }}
      className={cn("relative grid gap-1", COLUMNS[columns])}
    >
      {choices.map((choice) => (
        <Radio.Root
          key={choice.id}
          value={choice.id}
          disabled={choice.disabled ?? false}
          nativeButton
          render={<button type="button" />}
          data-choice={choice.id}
          data-pending={(pending === choice.id && value !== choice.id) || undefined}
          className={cn(
            "flex min-w-0 flex-col items-center justify-center gap-1 rounded-md border bg-background px-1 py-1 text-center text-2xs leading-tight text-muted-foreground outline-none hover:border-input hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-checked:border-tape data-checked:bg-tape/15 data-checked:font-medium data-checked:text-foreground data-disabled:pointer-events-none data-disabled:opacity-50 data-pending:border-dashed data-pending:border-foreground/60 data-pending:text-foreground",
            align === "start" && "items-start px-2 py-1.5 text-left",
            invalid && "data-pending:border-destructive",
            picture === undefined && "min-h-6",
          )}
        >
          {picture?.(choice.id)}
          <span className="w-full text-balance">{choice.label}</span>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
