import type { ReactNode } from "react";
import type { Problem } from "./problem";

export function ProblemText({ problem }: { readonly problem: Problem | undefined }) {
  if (problem === undefined) return null;
  return problem.unavailable ? (
    <p className="relative pb-0.5 text-2xs leading-snug text-muted-foreground" data-unavailable>
      {problem.message}
    </p>
  ) : (
    <p role="alert" className="relative pb-0.5 text-2xs leading-snug break-words text-destructive">
      {problem.message}
    </p>
  );
}

export function TouchFlash({ seq }: { readonly seq: number | undefined }) {
  return seq === undefined ? null : (
    <span
      key={seq}
      aria-hidden
      className="pointer-events-none absolute inset-0 animate-touched rounded-md"
    />
  );
}

export function Hint({ children }: { readonly children: ReactNode }) {
  return <p className="relative text-2xs leading-snug text-muted-foreground">{children}</p>;
}
