import type { ReactNode } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { ControlRow } from "./ControlRow";
import type { Problem } from "./problem";

export function SelectRow({
  id,
  label,
  options,
  value,
  placeholder,
  disabled = false,
  touched,
  problem,
  action,
  onSelect,
}: {
  readonly id: string;
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly value: string | null;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly touched?: number | undefined;
  readonly problem?: Problem | undefined;
  readonly action?: ReactNode;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <ControlRow
      id={id}
      label={label}
      htmlFor={`${id}-value`}
      problem={problem}
      touched={touched}
      action={action}
    >
      <Select
        items={options.map((option) => ({ value: option.id, label: option.label }))}
        value={value}
        disabled={disabled || problem?.unavailable === true}
        onValueChange={(next) => {
          if (next !== null && next !== value) onSelect(next);
        }}
      >
        <SelectTrigger
          id={`${id}-value`}
          size="sm"
          aria-labelledby={`${id}-label`}
          aria-invalid={(problem !== undefined && !problem.unavailable) || undefined}
          className="col-span-2 w-full"
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </ControlRow>
  );
}
