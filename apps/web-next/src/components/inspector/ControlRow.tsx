import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { ProblemText, TouchFlash } from "./Feedback";
import type { Problem } from "./problem";

export interface RowReset {
  readonly label: string;
  readonly run: () => void;
}

export function ResetButton({ label, run }: RowReset) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-xs" aria-label={label} onClick={run} />}
      >
        <RotateCcw />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// Every control in the inspector sits on this grid: label, track, value, one action. `wide`
// gives the label the track's column too, for controls that are only a value.
export function ControlRow({
  id,
  label,
  htmlFor,
  note,
  hint,
  adornment,
  wide = false,
  problem,
  touched,
  action,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly htmlFor?: string | undefined;
  readonly note?: ReactNode;
  readonly hint?: ReactNode;
  readonly adornment?: ReactNode;
  readonly wide?: boolean;
  readonly problem?: Problem | undefined;
  readonly touched?: number | undefined;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="group/row relative -mx-1.5 rounded-md px-1.5 py-0.5" data-control={id}>
      <TouchFlash seq={touched} />
      <div className="relative grid min-h-6 grid-cols-[7.5rem_minmax(0,1fr)_4.25rem_1.25rem] items-center gap-x-1.5">
        <div className={cn("flex min-w-0 items-center gap-1.5", wide && "col-span-2")}>
          <div className="min-w-0 flex-1 text-xs leading-tight">
            <label htmlFor={htmlFor} id={`${id}-label`}>
              {label}
            </label>
            {note !== undefined ? (
              <span className="block font-mono text-[0.625rem] text-fitted">{note}</span>
            ) : null}
          </div>
          {adornment}
        </div>
        {children}
        {action ?? <span />}
      </div>
      {hint !== undefined ? (
        <p className="relative pb-0.5 text-2xs leading-snug text-muted-foreground">{hint}</p>
      ) : null}
      <ProblemText problem={problem} />
    </div>
  );
}
