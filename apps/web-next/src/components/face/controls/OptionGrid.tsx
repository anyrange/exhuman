import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export interface Option<A> {
  readonly id: A;
  readonly label: ReactNode;
  readonly name: string;
}

const COLUMNS = {
  1: "grid-cols-1",
  3: "grid-cols-3",
  4: "grid-cols-4",
  6: "grid-cols-6",
} as const;

export function OptionGrid<A extends string | number>({
  label,
  options,
  columns = options.length % 4 === 0 ? 4 : 3,
  selected,
  adjusted = false,
  error,
  onPick,
}: {
  readonly label: string;
  readonly options: ReadonlyArray<Option<A>>;
  readonly columns?: keyof typeof COLUMNS;
  readonly selected: A | undefined;
  readonly adjusted?: boolean;
  readonly error?: string | undefined;
  readonly onPick: (id: A) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div role="group" aria-label={label} className={cn("grid gap-1", COLUMNS[columns])}>
        {options.map((option) => {
          const active = option.id === selected;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              aria-label={active && adjusted ? `${option.name}, adjusted since` : option.name}
              data-option={option.id}
              onClick={() => onPick(option.id)}
              className={cn(
                "relative flex min-h-7 min-w-0 items-center justify-center rounded-sm border bg-background/50 px-1 py-0.5 text-center text-2xs leading-tight outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50",
                active && "border-tape bg-tape/20 font-medium hover:bg-tape/25",
                active && adjusted && "border-dashed bg-tape/8 font-normal",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
      {error !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
