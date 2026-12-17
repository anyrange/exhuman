import type { ReactNode } from "react";
import { Switch } from "~/components/ui/switch";
import { ControlRow } from "./ControlRow";
import type { Problem } from "./problem";

export function SwitchRow({
  id,
  label,
  name,
  hint,
  checked,
  disabled = false,
  touched,
  problem,
  action,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly name?: string;
  readonly hint?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly touched?: number | undefined;
  readonly problem?: Problem | undefined;
  readonly action?: ReactNode;
  readonly onChange: (checked: boolean) => void;
}) {
  return (
    <ControlRow
      id={id}
      wide
      label={label}
      htmlFor={`${id}-value`}
      hint={hint}
      problem={problem}
      touched={touched}
      action={action}
    >
      <div className="flex justify-end">
        <Switch
          id={`${id}-value`}
          size="sm"
          aria-label={name ?? label}
          checked={checked}
          disabled={disabled || problem?.unavailable === true}
          aria-invalid={(problem !== undefined && !problem.unavailable) || undefined}
          onCheckedChange={onChange}
        />
      </div>
    </ControlRow>
  );
}
