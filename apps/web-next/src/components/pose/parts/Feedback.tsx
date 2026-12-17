import { SourceMark } from "~/components/common/SourceMark";
import { clockTime } from "~/lib/time";
import type { StateChange } from "~/state/eventLog";
import type { Problem } from "./problem";

export function ProblemText({ problem }: { readonly problem: Problem | undefined }) {
  if (problem === undefined) return null;
  return problem.unavailable ? (
    <p className="relative text-2xs leading-snug text-muted-foreground" data-unavailable>
      {problem.message}
    </p>
  ) : (
    <p role="alert" className="relative text-2xs leading-snug break-words text-destructive">
      {problem.message}
    </p>
  );
}

export function Touched({ seq }: { readonly seq: number | undefined }) {
  if (seq === undefined) return null;
  return (
    <span
      key={seq}
      aria-hidden
      className="pointer-events-none absolute inset-0 animate-touched rounded-md"
    />
  );
}

export function OutsideBanner({
  change,
  names,
}: {
  readonly change: StateChange | undefined;
  readonly names: ReadonlyArray<string>;
}) {
  if (change === undefined) return null;
  return (
    <div
      className="flex items-center gap-2 border-b bg-source-mcp/8 px-3 py-1.5 text-2xs"
      role="status"
    >
      <SourceMark source={change.source} client={change.client} className="shrink-0" />
      <span className="flex min-w-0 gap-1.5">
        <code className="shrink-0 font-mono">{change.command}</code>
        {names.length > 0 ? (
          <span className="truncate text-muted-foreground">changed {names.join(", ")}</span>
        ) : null}
      </span>
      <span className="ml-auto shrink-0 font-mono text-muted-foreground">
        {clockTime(change.at)}
      </span>
    </div>
  );
}
