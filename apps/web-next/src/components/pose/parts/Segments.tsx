import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import type { Choice } from "./ChoiceGrid";

export function Segments({
  label,
  choices,
  value,
  disabled = false,
  onSelect,
}: {
  readonly label: string;
  readonly choices: ReadonlyArray<Choice>;
  readonly value: string;
  readonly disabled?: boolean;
  readonly onSelect: (id: string) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      size="sm"
      spacing={0}
      variant="outline"
      disabled={disabled}
      value={[value]}
      onValueChange={(next) => {
        if (next[0] !== undefined) onSelect(next[0]);
      }}
    >
      {choices.map((choice) => (
        <ToggleGroupItem
          key={choice.id}
          value={choice.id}
          className="text-2xs font-normal text-muted-foreground aria-pressed:bg-tape/20 aria-pressed:font-medium aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_var(--tape)]"
        >
          {choice.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
