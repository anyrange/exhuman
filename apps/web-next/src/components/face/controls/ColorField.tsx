import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "~/lib/utils";

const normalizeHex = (text: string) => {
  const digits = text.trim().replace(/^#/, "").toLowerCase();
  const full = /^[0-9a-f]{3}$/.test(digits) ? digits.replace(/./g, "$&$&") : digits;
  return /^[0-9a-f]{6}$/.test(full) ? `#${full}` : undefined;
};

export function ColorField({
  id,
  label,
  value,
  invalid,
  className,
  onChange,
  onCommit,
  onProblem,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly invalid: boolean;
  readonly className?: string;
  readonly onChange: (value: string) => void;
  readonly onCommit: (value: string) => void;
  readonly onProblem: (problem: string | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null);
  const commitPicked = useEffectEvent((next: string) => onCommit(next));

  // React's onChange follows the native input event; only the native change event marks the moment
  // the person closes the picker.
  useEffect(() => {
    const node = picker.current;
    if (node === null) return;
    const closed = () => commitPicked(node.value);
    node.addEventListener("change", closed);
    return () => node.removeEventListener("change", closed);
  }, []);

  const submit = () => {
    if (draft === undefined) return;
    const next = normalizeHex(draft);
    setDraft(undefined);
    if (next === undefined) onProblem("Use a #RRGGBB color");
    else if (next !== value.toLowerCase()) onCommit(next);
  };

  return (
    <div
      className={cn(
        "flex h-6 items-center gap-1.5 rounded-sm border bg-background/70 pr-1 pl-0.5 has-focus-visible:border-ring has-focus-visible:ring-2 has-focus-visible:ring-ring/40 has-aria-invalid:border-destructive",
        className,
      )}
    >
      <input
        ref={picker}
        type="color"
        aria-label={`${label} picker`}
        value={value.toLowerCase()}
        onChange={(event) => onChange(event.target.value)}
        className="h-4.5 w-8 shrink-0 cursor-pointer appearance-none rounded-[3px] border-0 bg-transparent p-0 outline-none [&::-moz-color-swatch]:rounded-[3px] [&::-moz-color-swatch]:border-border [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-border [&::-webkit-color-swatch-wrapper]:p-0"
      />
      <input
        id={id}
        aria-label={`${label} hex`}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        className="w-full min-w-0 bg-transparent font-mono text-2xs outline-none"
        value={draft ?? value.toLowerCase()}
        onChange={(event) => {
          setDraft(event.target.value);
          onProblem(undefined);
        }}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
          if (event.key === "Escape") {
            setDraft(undefined);
            onProblem(undefined);
          }
        }}
      />
    </div>
  );
}
