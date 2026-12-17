import { useAtomValue } from "@effect/atom-react";
import * as Exit from "effect/Exit";
import { AsyncResult } from "effect/reactivity";
import { Camera, GitCompare, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { formatValue } from "~/components/common/ValueView";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { clockTime } from "~/lib/time";
import { cn } from "~/lib/utils";
import { revisionAtom } from "~/state/events";

interface DiffView {
  readonly name: string;
  readonly equal: boolean;
  readonly diff: ReadonlyArray<{
    readonly path: string;
    readonly from: unknown;
    readonly to: unknown;
  }>;
}

function DiffList({ view }: { readonly view: DiffView }) {
  if (view.equal)
    return (
      <p className="px-3 py-1 text-2xs text-muted-foreground">Identical to the current state.</p>
    );
  return (
    <table
      className="mx-3 mb-1.5 self-start font-mono text-2xs"
      aria-label={`Differences from ${view.name}`}
    >
      <thead className="text-left text-muted-foreground">
        <tr>
          <th className="py-0.5 pr-6 font-normal">State path</th>
          <th className="py-0.5 pr-6 font-normal">In {view.name}</th>
          <th className="py-0.5 font-normal">Now</th>
        </tr>
      </thead>
      <tbody>
        {view.diff.map((entry) => (
          <tr key={entry.path}>
            <td className="pr-6">{entry.path}</td>
            <td className="pr-6 text-muted-foreground">{formatValue(entry.from)}</td>
            <td>{formatValue(entry.to)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Snapshots({ session }: { readonly session: string }) {
  const revision = useAtomValue(revisionAtom(session));
  const result = useQuery("snapshot.list", {}, session);
  const { invoke, pending } = useCommand("snapshots");
  const [name, setName] = useState("");
  const [diff, setDiff] = useState<DiffView | undefined>(undefined);
  const snapshots = AsyncResult.isSuccess(result) ? result.value.output.snapshots : [];
  const suggested = `rev-${revision}`;

  const create = async () => {
    const exit = await invoke(
      "snapshot.create",
      { name: name.trim() === "" ? suggested : name.trim() },
      { session },
    );
    if (Exit.isSuccess(exit)) setName("");
  };

  const compare = async (snapshot: string) => {
    if (diff?.name === snapshot) {
      setDiff(undefined);
      return;
    }
    const exit = await invoke("snapshot.diff", { name: snapshot }, { session });
    if (Exit.isSuccess(exit)) setDiff({ name: snapshot, ...exit.value.output });
  };

  return (
    <div className="flex flex-col">
      <form
        className="flex items-center gap-1.5 border-b px-3 py-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <Input
          aria-label="Snapshot name"
          value={name}
          placeholder={suggested}
          className="h-6 max-w-56 font-mono text-2xs"
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          <Camera data-icon="inline-start" />
          Take snapshot
        </Button>
        <span className="ml-auto text-2xs text-muted-foreground">
          Snapshots store the exact state. Restoring is an undoable edit.
        </span>
      </form>
      {snapshots.length === 0 ? (
        <Empty className="py-5">
          <EmptyHeader>
            <EmptyTitle className="text-xs">No snapshots</EmptyTitle>
            <EmptyDescription className="text-2xs">
              Take one before a risky change to compare or return to it later.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol aria-label="Snapshots" className="flex flex-col">
          {snapshots.map((snapshot) => (
            <li
              key={snapshot.name}
              className={cn(
                "flex flex-col border-b border-border/60",
                diff?.name === snapshot.name && "bg-accent/40",
              )}
            >
              <div className="grid grid-cols-[minmax(0,1fr)_3rem_4.25rem_auto] items-center gap-2 px-3 py-0.5 text-2xs">
                <span className="truncate font-mono text-xs">
                  {snapshot.name}
                  {snapshot.note !== undefined ? (
                    <span className="ml-2 font-sans text-2xs text-muted-foreground">
                      {snapshot.note}
                    </span>
                  ) : null}
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  r{snapshot.revision}
                </span>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {clockTime(snapshot.at)}
                </span>
                <span className="flex items-center gap-0.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-pressed={diff?.name === snapshot.name}
                    onClick={() => void compare(snapshot.name)}
                  >
                    <GitCompare data-icon="inline-start" />
                    Compare
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      void invoke("snapshot.restore", { name: snapshot.name }, { session })
                    }
                  >
                    <RotateCcw data-icon="inline-start" />
                    Restore
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Delete ${snapshot.name}`}
                    onClick={() =>
                      void invoke("snapshot.delete", { name: snapshot.name }, { session })
                    }
                  >
                    <X />
                  </Button>
                </span>
              </div>
              {diff?.name === snapshot.name ? <DiffList view={diff} /> : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
