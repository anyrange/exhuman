import type { BodyControl } from "@exhuman/contracts";
import { Pin, PinOff } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { failureOf, useCommand } from "~/hooks/useCommand";
import { describeError, errorMessage } from "~/rpc/errors";
import { cn } from "~/lib/utils";
import { formatMeasure, stepFor } from "./params";
import { TapeSlider } from "./TapeSlider";
import { useLiveEdit } from "./useLiveEdit";

export interface BodyRowProps {
  readonly control: BodyControl;
  readonly session: string;
  readonly revision: number;
  readonly synced: boolean;
  readonly touchedSeq: number | undefined;
}

export function BodyRow({ control, session, revision, synced, touchedSeq }: BodyRowProps) {
  const step = stepFor(control);
  const { invoke } = useCommand(`body:${control.key}`);
  const [local, setLocal] = useState<number | undefined>(undefined);
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const [waitFor, setWaitFor] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);

  const lastRevision = useRef<number | undefined>(undefined);
  const caughtUp = waitFor !== undefined && synced && revision >= waitFor;

  const send = async (value: number, gesture: string | undefined) => {
    const exit = await invoke(
      "body.set",
      { values: { [control.key]: value } },
      {
        session,
        quiet: true,
        ...(gesture !== undefined ? { coalesce: `body.${control.key}.${gesture}` } : {}),
      },
    );
    const failure = failureOf(exit);
    if (failure !== undefined) {
      const view = describeError(failure);
      setError(view.issues[0]?.message ?? errorMessage(failure));
      setLocal(undefined);
      return;
    }
    setError(undefined);
    if (exit._tag === "Success") lastRevision.current = exit.value.change?.revision ?? revision;
  };

  const live = useLiveEdit(
    (value, gesture) => send(value, gesture),
    () => setWaitFor(lastRevision.current ?? revision),
  );

  const pin = useCommand(`pin:${control.key}`);
  const shown = local !== undefined && !caughtUp ? local : control.value;
  const text = draft ?? formatMeasure(shown, step);
  const fittedDiffers = control.pinned && Math.abs(control.fitted - control.value) >= step / 2;

  const submitDraft = () => {
    if (draft === undefined) return;
    const value = Number(draft.replace(",", "."));
    setDraft(undefined);
    if (draft.trim() === "" || !Number.isFinite(value)) {
      setError("Enter a number");
      return;
    }
    if (value === control.value) return;
    setWaitFor(undefined);
    setLocal(value);
    void send(value, undefined).then(() => setWaitFor(lastRevision.current ?? revision));
  };

  return (
    <div
      className="group/row relative -mx-1.5 flex flex-col gap-1 rounded-md px-1.5 py-1.5"
      data-control={control.key}
      data-pinned={control.pinned || undefined}
    >
      {touchedSeq !== undefined ? (
        <span
          key={touchedSeq}
          aria-hidden
          className="pointer-events-none absolute inset-0 animate-touched rounded-md"
        />
      ) : null}
      <div className="relative flex items-center gap-1.5">
        <label htmlFor={`body-${control.key}`} className="min-w-0 flex-1 truncate text-xs">
          {control.label}
          {control.estimated ? (
            <span className="ml-1.5 text-2xs text-muted-foreground">estimated</span>
          ) : null}
        </label>
        {fittedDiffers ? (
          <Tooltip>
            <TooltipTrigger render={<span className="font-mono text-2xs text-fitted" />}>
              {formatMeasure(control.fitted, step)}
            </TooltipTrigger>
            <TooltipContent>
              The solver reached {formatMeasure(control.fitted, step)} for this target
            </TooltipContent>
          </Tooltip>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-pressed={control.pinned}
                aria-label={control.pinned ? `Unpin ${control.label}` : `Pin ${control.label}`}
                className={cn(
                  control.pinned
                    ? "text-tape-ink"
                    : "text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
                )}
                onClick={() =>
                  void pin.invoke(
                    "body.pin",
                    { keys: [control.key], off: control.pinned },
                    { session },
                  )
                }
              />
            }
          >
            {control.pinned ? <Pin /> : <PinOff />}
          </TooltipTrigger>
          <TooltipContent>
            {control.pinned
              ? "Pinned: other edits keep this value. Click to let the solver move it."
              : "Pin at the current value"}
          </TooltipContent>
        </Tooltip>
        <div className="flex h-6 items-center rounded-sm border bg-background has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-aria-invalid:border-destructive">
          <input
            id={`body-${control.key}`}
            inputMode="decimal"
            aria-invalid={error !== undefined || undefined}
            className="w-13 bg-transparent px-1.5 text-right font-mono text-2xs outline-none"
            value={text}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(undefined);
            }}
            onBlur={submitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitDraft();
              if (event.key === "Escape") {
                setDraft(undefined);
                setError(undefined);
              }
            }}
          />
          <span className="w-6 pr-1.5 text-right font-mono text-2xs text-muted-foreground">
            {control.unit}
          </span>
        </div>
      </div>
      <TapeSlider
        label={control.label}
        value={shown}
        min={control.min}
        max={control.max}
        step={step}
        fitted={control.fitted}
        pinned={control.pinned || local !== undefined}
        onChange={(value) => {
          setWaitFor(undefined);
          setLocal(value);
          setError(undefined);
          live.change(value);
        }}
        onCommit={(value) => {
          setLocal(value);
          live.commit(value);
        }}
      />
      {error !== undefined ? (
        <p role="alert" className="relative text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
