import type { BodyControl } from "@exhuman/contracts";
import { Pin, PinOff } from "lucide-react";
import { call, useSend } from "~/components/inspector/calls";
import { useAction } from "~/components/inspector/useAction";
import { ProblemText } from "~/components/inspector/Feedback";
import { differs } from "~/components/inspector/numbers";
import { ValueRow } from "~/components/inspector/ValueRow";
import { Button } from "~/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { cn } from "~/lib/utils";
import { decimalsFor, formatMeasure, measureId, stepFor } from "./params";

function PinToggle({
  control,
  pending,
  onToggle,
}: {
  readonly control: BodyControl;
  readonly pending: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-pressed={control.pinned}
            aria-label={control.pinned ? `Unpin ${control.label}` : `Pin ${control.label}`}
            disabled={pending}
            className={cn(
              control.pinned
                ? "text-tape-ink"
                : "text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
            )}
            onClick={onToggle}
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
  );
}

export function BodyRow({
  control,
  touched,
}: {
  readonly control: BodyControl;
  readonly touched: number | undefined;
}) {
  const step = stepFor(control);
  const id = measureId(control.key);
  const send = useSend(id);
  const pin = useAction(`${id}.pin`);
  const fitted = `solver reached ${formatMeasure(control.fitted, step)}`;
  const missed = control.pinned && differs(control.fitted, control.value, step);
  return (
    <>
      <ValueRow
        id={id}
        label={control.label}
        value={control.value}
        min={control.min}
        max={control.max}
        step={step}
        decimals={decimalsFor(step)}
        unit={control.unit}
        set={control.pinned}
        note={missed ? fitted : control.estimated ? "estimated" : undefined}
        marker={missed ? { value: control.fitted, label: fitted } : undefined}
        touched={touched}
        action={
          <PinToggle
            control={control}
            pending={pin.pending !== undefined}
            onToggle={() =>
              void pin.run(call("body.pin", { keys: [control.key], off: control.pinned }))
            }
          />
        }
        send={(value, coalesce) =>
          send(call("body.set", { values: { [control.key]: value } }), coalesce)
        }
      />
      <ProblemText problem={pin.problem} />
    </>
  );
}
