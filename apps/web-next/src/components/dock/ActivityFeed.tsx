import { useAtomValue } from "@effect/atom-react";
import { SourceMark } from "~/components/common/SourceMark";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { inputSummary, summariseValue } from "~/lib/summary";
import { clockTime } from "~/lib/time";
import { cn } from "~/lib/utils";
import { eventLogAtom } from "~/state/events";
import { isOutsideState, type ActivityEntry, type EventLog } from "~/state/eventLog";

const inSession = (session: string) => (entry: ActivityEntry) =>
  entry.session === session || entry.session === null;

export const readsFor = (log: EventLog, session: string) =>
  log.reads.filter((entry) => entry.source !== "you" && inSession(session)(entry));

export const activityFor = (log: EventLog, session: string, withReads = false) => {
  const edits = log.activity.filter(inSession(session));
  return withReads
    ? [...edits, ...readsFor(log, session)].toSorted((a, b) => b.seq - a.seq)
    : edits;
};

function Outcome({ entry }: { readonly entry: ActivityEntry }) {
  if (!entry.ok) {
    return (
      <span className="min-w-0 truncate text-destructive" title={entry.error?.message}>
        <span className="font-mono">{entry.error?.code ?? "error"}</span> {entry.error?.message}
      </span>
    );
  }
  if (entry.diff.length > 0) {
    return (
      <span className="min-w-0 truncate text-muted-foreground">
        {entry.diff.slice(0, 3).map((change) => (
          <span key={change.path} className="mr-2.5">
            <span className="text-foreground/80">{change.path}</span> {summariseValue(change.from)}
            <span className="px-0.5">→</span>
            <span className="text-foreground">{summariseValue(change.to)}</span>
          </span>
        ))}
        {entry.diff.length > 3 ? <span>and {entry.diff.length - 3} more</span> : null}
      </span>
    );
  }
  if (entry.changed.length > 0)
    return (
      <span className="min-w-0 truncate text-muted-foreground">{entry.changed.join(", ")}</span>
    );
  if (isOutsideState(entry.command)) return null;
  return <span className="text-muted-foreground">{entry.readOnly ? "read" : "no change"}</span>;
}

export function ActivityRow({
  entry,
  dense = false,
}: {
  readonly entry: ActivityEntry;
  readonly dense?: boolean;
}) {
  return (
    <li
      className={cn(
        "grid min-w-0 grid-cols-[4.25rem_7.5rem_9rem_minmax(0,1fr)_3rem] items-baseline gap-2 px-3 font-mono text-2xs",
        dense ? "py-0" : "border-b border-border/60 py-1",
        !entry.ok && !dense && "bg-destructive/5",
      )}
      data-ok={entry.ok}
    >
      <span className="text-muted-foreground tabular-nums">{clockTime(entry.at)}</span>
      <SourceMark source={entry.source} client={entry.client} />
      <span className="truncate" title={entry.command}>
        {entry.command}
        {entry.repeats > 1 ? (
          <span
            className="text-muted-foreground"
            title={
              entry.readOnly ? `Read ${entry.repeats} times` : `${entry.repeats} steps, one drag`
            }
          >
            {" "}
            ×{entry.repeats}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 gap-2">
        <span
          className="max-w-[45%] shrink-0 truncate text-muted-foreground"
          title={inputSummary(entry.input)}
        >
          {inputSummary(entry.input)}
        </span>
        <Outcome entry={entry} />
      </span>
      <span className="text-right text-muted-foreground tabular-nums">
        {Math.round(entry.ms)} ms
      </span>
    </li>
  );
}

export function ActivityFeed({
  session,
  withReads,
}: {
  readonly session: string;
  readonly withReads: boolean;
}) {
  const log = useAtomValue(eventLogAtom);
  const entries = activityFor(log, session, withReads);
  if (entries.length === 0) {
    return (
      <Empty className="h-full py-6">
        <EmptyHeader>
          <EmptyTitle className="text-xs">No edits yet</EmptyTitle>
          <EmptyDescription className="text-2xs">
            Edits from this page, the exh CLI and MCP agents appear here as they run.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ol aria-label="Activity" className="flex flex-col">
      {entries.map((entry) => (
        <ActivityRow key={entry.seq} entry={entry} />
      ))}
    </ol>
  );
}
