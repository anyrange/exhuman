import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";

export function ControlRow({
  id,
  label,
  note,
  error,
  touchedSeq,
  reset,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly note?: ReactNode;
  readonly error: string | undefined;
  readonly touchedSeq: number | undefined;
  readonly reset?: { readonly label: string; readonly run: () => void } | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="group/row relative -mx-1.5 rounded-md px-1.5 py-0.5"
      data-control={id}
      data-touched={touchedSeq !== undefined || undefined}
    >
      {touchedSeq !== undefined ? (
        <span
          key={touchedSeq}
          aria-hidden
          className="pointer-events-none absolute inset-0 animate-touched rounded-md"
        />
      ) : null}
      <div className="relative grid min-h-6 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_3.75rem_1.25rem] items-center gap-x-1.5">
        <div className="min-w-0 text-xs leading-tight">
          {label}
          {note !== undefined ? (
            <span className="block font-mono text-[0.625rem] text-fitted">{note}</span>
          ) : null}
        </div>
        {children}
        {reset !== undefined ? (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={reset.label}
            title={reset.label}
            onClick={reset.run}
          >
            <RotateCcw />
          </Button>
        ) : (
          <span />
        )}
      </div>
      {error !== undefined ? (
        <p role="alert" className="relative pb-1 text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
