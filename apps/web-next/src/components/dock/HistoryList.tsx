import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { SourceMark } from "~/components/common/SourceMark";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { inputSummary } from "~/lib/summary";
import { clockTime } from "~/lib/time";
import { cn } from "~/lib/utils";
import { eventLogAtom } from "~/state/events";
import { sourceOf } from "~/state/eventLog";

interface Row {
  readonly revision: number;
  readonly command: string;
  readonly client: string | null;
  readonly input: unknown;
  readonly changed: ReadonlyArray<string>;
  readonly at: string;
}

function HistoryRow({
  row,
  self,
  undone,
  action,
  onAction,
}: {
  readonly row: Row;
  readonly self: string;
  readonly undone: boolean;
  readonly action: string;
  readonly onAction: () => void;
}) {
  return (
    <li
      className={cn(
        "group/history grid grid-cols-[3rem_4.25rem_7.5rem_9rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/60 px-3 py-0.5 font-mono text-2xs",
        undone && "text-muted-foreground opacity-60",
      )}
    >
      <span className="tabular-nums">r{row.revision}</span>
      <span className="text-muted-foreground tabular-nums">{clockTime(row.at)}</span>
      <SourceMark source={sourceOf(row.client, self)} client={row.client} />
      <span className="truncate">{row.command}</span>
      <span className="truncate text-muted-foreground" title={row.changed.join(", ")}>
        {inputSummary(row.input) || row.changed.join(", ")}
      </span>
      <Button
        size="xs"
        variant="ghost"
        className="opacity-0 group-hover/history:opacity-100 focus-visible:opacity-100"
        onClick={onAction}
      >
        {action}
      </Button>
    </li>
  );
}

export function HistoryList({ session }: { readonly session: string }) {
  const result = useQuery("history", { limit: 60 }, session);
  const { self } = useAtomValue(eventLogAtom);
  const { invoke } = useCommand("history");
  if (!AsyncResult.isSuccess(result)) return null;
  const { undo, redo, revision } = result.value.output;
  if (undo.length === 0 && redo.length === 0) {
    return (
      <Empty className="h-full py-6">
        <EmptyHeader>
          <EmptyTitle className="text-xs">Nothing to undo</EmptyTitle>
          <EmptyDescription className="text-2xs">
            Every edit becomes an undo step, whoever made it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ol aria-label="History" className="flex flex-col">
      {[...redo].reverse().map((row, index) => (
        <HistoryRow
          key={`redo-${row.revision}-${row.at}`}
          row={row}
          self={self}
          undone
          action="Redo to here"
          onAction={() => void invoke("redo", { steps: redo.length - index }, { session })}
        />
      ))}
      <li className="flex items-center gap-2 px-3 py-1 text-2xs font-medium text-tape-ink">
        <span className="h-px flex-1 bg-tape" />
        Current, revision {revision}
        <span className="h-px flex-1 bg-tape" />
      </li>
      {undo.map((row, index) => (
        <HistoryRow
          key={`undo-${row.revision}-${row.at}`}
          row={row}
          self={self}
          undone={false}
          action={index === 0 ? "Undo" : "Undo to here"}
          onAction={() => void invoke("undo", { steps: index + 1 }, { session })}
        />
      ))}
    </ol>
  );
}
