import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { ProblemText, TouchFlash } from "./Feedback";
import type { Problem } from "./problem";

export interface Option<A extends string | number> {
  readonly id: A;
  readonly label: string;
  readonly name?: string | undefined;
  readonly detail?: ReactNode;
  readonly title?: string | undefined;
  readonly picture?: ReactNode;
  readonly mark?: ReactNode;
  readonly disabled?: boolean;
}

const COLUMNS = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
} as const;

const PICTURE = {
  swatch: "h-7",
  figure: "h-12 pt-1",
  bust: "h-15 pt-1",
  garment: "aspect-[5/4] p-1.5",
} as const;

export type OptionColumns = keyof typeof COLUMNS;

function OptionTile<A extends string | number>({
  option,
  selected,
  adjusted,
  pending,
  disabled,
  align,
  picture,
  onSelect,
}: {
  readonly option: Option<A>;
  readonly selected: boolean;
  readonly adjusted: boolean;
  readonly pending: boolean;
  readonly disabled: boolean;
  readonly align: "center" | "start";
  readonly picture: keyof typeof PICTURE;
  readonly onSelect: (id: A) => void;
}) {
  const pictured = option.picture !== undefined;
  const name = option.name ?? option.label;
  return (
    <button
      type="button"
      title={option.title}
      aria-pressed={selected}
      aria-label={selected && adjusted ? `${name}, adjusted since` : option.name}
      aria-busy={pending || undefined}
      disabled={disabled}
      data-option={option.id}
      onClick={() => onSelect(option.id)}
      className={cn(
        "relative flex min-w-0 flex-col overflow-hidden rounded-md border bg-background/60 text-2xs leading-tight outline-none hover:border-foreground/35 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        selected && "border-tape bg-tape/15 font-medium hover:border-tape",
        selected && adjusted && "border-dashed bg-tape/5 font-normal",
        pending && !selected && "border-dashed border-foreground/60",
      )}
    >
      {pictured ? (
        <span
          className={cn(
            "relative grid w-full place-items-center overflow-hidden bg-muted/60",
            PICTURE[picture],
          )}
        >
          {option.picture}
        </span>
      ) : null}
      <span
        className={cn(
          "flex min-h-6 w-full min-w-0 flex-1 flex-col justify-center px-1.5 py-1",
          align === "center" ? "text-center" : "text-left",
        )}
      >
        <span className="line-clamp-2 text-balance">{option.label}</span>
        {option.detail !== undefined ? (
          <span className="truncate text-[0.625rem] font-normal text-muted-foreground">
            {option.detail}
          </span>
        ) : null}
      </span>
      {pending && !selected ? (
        <span className="absolute inset-0 grid place-items-center bg-background/70">
          <Spinner />
        </span>
      ) : null}
      {pictured && (selected || option.mark !== undefined) ? (
        <span
          className={cn(
            "absolute top-1 right-1 grid size-4 place-items-center rounded-full [&_svg]:size-2.5",
            selected ? "bg-tape text-tape-foreground" : "bg-background/80 text-muted-foreground",
          )}
        >
          {option.mark ?? <Check strokeWidth={3} />}
        </span>
      ) : null}
    </button>
  );
}

// `value` is what the daemon confirmed. An option that was sent but not confirmed yet is outlined,
// never filled.
export function OptionGrid<A extends string | number>({
  id,
  label,
  options,
  value,
  pending,
  adjusted = false,
  columns = 4,
  picture = "swatch",
  align = "center",
  disabled = false,
  problem,
  touched,
  onSelect,
}: {
  readonly id?: string | undefined;
  readonly label: string;
  readonly options: ReadonlyArray<Option<A>>;
  readonly value: A | ReadonlySet<A> | undefined;
  readonly pending?: string | undefined;
  readonly adjusted?: boolean;
  readonly columns?: OptionColumns;
  readonly picture?: keyof typeof PICTURE;
  readonly align?: "center" | "start";
  readonly disabled?: boolean;
  readonly problem?: Problem | undefined;
  readonly touched?: number | undefined;
  readonly onSelect: (id: A) => void;
}) {
  const chosen = (option: A) => (typeof value === "object" ? value.has(option) : option === value);
  return (
    <div className="relative flex flex-col gap-1" data-control={id}>
      <div role="group" aria-label={label} className={cn("grid gap-1", COLUMNS[columns])}>
        {options.map((option) => (
          <OptionTile
            key={option.id}
            option={option}
            selected={chosen(option.id)}
            adjusted={adjusted}
            pending={pending === String(option.id)}
            disabled={disabled || option.disabled === true || problem?.unavailable === true}
            align={align}
            picture={picture}
            onSelect={onSelect}
          />
        ))}
      </div>
      <TouchFlash seq={touched} />
      <ProblemText problem={problem} />
    </div>
  );
}
