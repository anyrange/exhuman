import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";
import { TouchMark } from "./TouchMark";

export function OptionTile({
  label,
  detail,
  picture,
  mark,
  selected,
  pending = false,
  pictureClassName,
  title,
  touched,
  onSelect,
}: {
  readonly label: string;
  readonly detail?: ReactNode;
  readonly picture: ReactNode;
  readonly mark?: ReactNode;
  readonly selected: boolean;
  readonly pending?: boolean;
  readonly pictureClassName?: string;
  readonly title?: string;
  readonly touched?: number | undefined;
  readonly onSelect: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={selected}
      aria-busy={pending || undefined}
      data-option={label}
      onClick={onSelect}
      className={cn(
        "group/tile relative flex min-w-0 flex-col overflow-hidden rounded-md border bg-background text-left transition-colors outline-none hover:border-foreground/35 focus-visible:ring-2 focus-visible:ring-ring/50",
        selected && "border-tape ring-1 ring-tape hover:border-tape",
      )}
    >
      <span
        className={cn(
          "relative grid w-full place-items-center overflow-hidden bg-muted/60",
          pictureClassName,
        )}
      >
        {picture}
        {pending ? (
          <span className="absolute inset-0 grid place-items-center bg-background/70">
            <Spinner />
          </span>
        ) : null}
      </span>
      <span className="flex min-h-7 w-full min-w-0 flex-1 flex-col justify-center px-1.5 py-1">
        <span className="line-clamp-2 text-2xs leading-tight font-medium">{label}</span>
        {detail !== undefined ? (
          <span className="truncate text-[0.625rem] leading-tight text-muted-foreground">
            {detail}
          </span>
        ) : null}
      </span>
      <TouchMark tick={touched} />
      {selected || mark !== undefined ? (
        <span
          className={cn(
            "absolute top-1 right-1 grid size-4 place-items-center rounded-full [&_svg]:size-2.5",
            selected ? "bg-tape text-tape-foreground" : "bg-background/80 text-muted-foreground",
          )}
        >
          {mark ?? <Check strokeWidth={3} />}
        </span>
      ) : null}
    </button>
  );
}
