import type { Side } from "@exhuman/contracts";
import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";

export interface Segment<A extends string> {
  readonly id: A;
  readonly label: ReactNode;
  readonly name?: string;
  readonly swatch?: string | null | undefined;
  readonly mark?: string | undefined;
}

export function Segments<A extends string>({
  label,
  segments,
  value,
  fill = false,
  wrap = false,
  disabled = false,
  onSelect,
}: {
  readonly label: string;
  readonly segments: ReadonlyArray<Segment<A>>;
  readonly value: A | undefined;
  readonly fill?: boolean;
  readonly wrap?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: (id: A) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      size="sm"
      spacing={wrap ? 1 : 0}
      variant="outline"
      disabled={disabled}
      className={cn(fill && "w-full", wrap && "flex-wrap")}
      value={value === undefined ? [] : [value]}
      onValueChange={([next]) => {
        const picked = segments.find((segment) => segment.id === next);
        if (picked !== undefined) onSelect(picked.id);
      }}
    >
      {segments.map((segment) => (
        <ToggleGroupItem
          key={segment.id}
          value={segment.id}
          aria-label={segment.name}
          title={segment.name}
          className={cn(fill && "flex-1")}
        >
          {segment.swatch !== undefined ? (
            <span
              aria-hidden
              className="size-2.5 rounded-full ring-1 ring-foreground/20 ring-inset"
              style={{ backgroundColor: segment.swatch ?? "transparent" }}
            />
          ) : null}
          {segment.label}
          {segment.mark !== undefined ? (
            <span role="img" aria-label={segment.mark} className="size-1.5 rounded-full bg-tape" />
          ) : null}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const SIDES: ReadonlyArray<Segment<Side>> = [
  { id: "both", label: "Both" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];

export function SidePicker({
  label,
  side,
  fill = false,
  onSide,
}: {
  readonly label: string;
  readonly side: Side;
  readonly fill?: boolean;
  readonly onSide: (side: Side) => void;
}) {
  return <Segments label={label} segments={SIDES} value={side} fill={fill} onSelect={onSide} />;
}
