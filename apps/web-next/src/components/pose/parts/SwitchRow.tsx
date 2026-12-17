import { Switch } from "~/components/ui/switch";
import { ProblemText, Touched } from "./Feedback";
import type { Problem } from "./problem";

export function SwitchRow({
  id,
  label,
  hint,
  checked,
  disabled = false,
  touchedSeq,
  problem,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly touchedSeq?: number | undefined;
  readonly problem?: Problem | undefined;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <div
      className="relative -mx-1.5 flex flex-col gap-0.5 rounded-md px-1.5 py-1"
      data-control={id}
    >
      <Touched seq={touchedSeq} />
      <div className="relative flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs">
          {label}
        </label>
        <Switch
          id={id}
          size="sm"
          checked={checked}
          disabled={disabled || problem?.unavailable === true}
          aria-invalid={(problem !== undefined && !problem.unavailable) || undefined}
          onCheckedChange={onChange}
        />
      </div>
      {hint !== undefined ? (
        <p className="relative text-2xs leading-snug text-muted-foreground">{hint}</p>
      ) : null}
      <ProblemText problem={problem} />
    </div>
  );
}
