import { RotateCcw } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { formatMeasure } from "~/components/body/params";
import { TapeSlider } from "~/components/body/TapeSlider";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { ControlError, TouchMark } from "./TouchMark";
import { useConfirmedValue, type SendValue, type Sync } from "./useConfirmedValue";

export interface Reset {
  readonly value: number;
  readonly label: string;
}

export function ResetButton({
  label,
  onReset,
}: {
  readonly label: string;
  readonly onReset: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-xs" aria-label={label} onClick={onReset} />}
      >
        <RotateCcw />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function ValueRow({
  name,
  label,
  note,
  unit = "",
  value,
  min,
  max,
  step,
  emphasised = false,
  reset,
  sync,
  touched,
  send,
}: {
  readonly name: string;
  readonly label: string;
  readonly note?: ReactNode;
  readonly unit?: string;
  readonly value: number | null;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly emphasised?: boolean;
  readonly reset?: Reset | undefined;
  readonly sync: Sync;
  readonly touched: number | undefined;
  readonly send: SendValue;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const edit = useConfirmedValue({ name, value, sync, send });
  const text = draft ?? (edit.shown === null ? "" : formatMeasure(edit.shown, step));

  const submitDraft = () => {
    if (draft === undefined) return;
    const next = Number(draft.replace(",", "."));
    setDraft(undefined);
    if (draft.trim() === "" || !Number.isFinite(next)) {
      edit.setError("Enter a number");
      return;
    }
    if (next !== value) edit.set(next);
  };

  return (
    <div
      className="relative -mx-1.5 flex flex-col gap-1 rounded-md px-1.5 py-1.5"
      data-control={name}
    >
      <TouchMark tick={touched} />
      <div className="relative flex items-center gap-1.5">
        <label htmlFor={id} className="min-w-0 flex-1 truncate text-xs">
          {label}
          {note !== undefined ? (
            <span className="ml-1.5 text-2xs text-muted-foreground">{note}</span>
          ) : null}
        </label>
        {reset !== undefined && value !== reset.value ? (
          <ResetButton label={reset.label} onReset={() => edit.set(reset.value)} />
        ) : null}
        <div className="flex h-6 items-center rounded-sm border bg-background has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-aria-invalid:border-destructive">
          <input
            id={id}
            inputMode="decimal"
            placeholder="unset"
            aria-invalid={edit.error !== undefined || undefined}
            className="w-13 bg-transparent px-1.5 text-right font-mono text-2xs outline-none"
            value={text}
            onChange={(event) => {
              setDraft(event.target.value);
              edit.setError(undefined);
            }}
            onBlur={submitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") {
                setDraft(undefined);
                edit.setError(undefined);
              }
            }}
          />
          <span className="w-6 pr-1.5 text-right font-mono text-2xs text-muted-foreground">
            {unit}
          </span>
        </div>
      </div>
      <TapeSlider
        label={label}
        value={edit.shown ?? min}
        min={min}
        max={max}
        step={step}
        pinned={emphasised || edit.editing}
        onChange={edit.change}
        onCommit={edit.commit}
      />
      <ControlError message={edit.error} />
    </div>
  );
}
