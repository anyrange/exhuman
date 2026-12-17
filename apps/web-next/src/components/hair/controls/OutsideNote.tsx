import { SourceMark } from "~/components/common/SourceMark";
import { clockTime } from "~/lib/time";
import type { StateChange } from "~/state/eventLog";

const SHOWN = 2;

export const summarise = (names: ReadonlyArray<string>) => {
  const unique = [...new Set(names)];
  const rest = unique.length - SHOWN;
  return rest > 0 ? `${unique.slice(0, SHOWN).join(", ")} +${rest}` : unique.join(", ");
};

export function OutsideNote({
  change,
  names,
}: {
  readonly change: StateChange;
  readonly names: ReadonlyArray<string>;
}) {
  return (
    <div
      className="flex items-center gap-2 border-b bg-source-mcp/8 px-3 py-1.5 text-2xs"
      role="status"
    >
      <SourceMark source={change.source} client={change.client} className="shrink-0" />
      <span className="min-w-0 truncate">
        <code className="font-mono">{change.command}</code>
        {names.length > 0 ? (
          <span className="ml-2 text-muted-foreground">{summarise(names)}</span>
        ) : null}
      </span>
      <span className="ml-auto shrink-0 font-mono text-muted-foreground">
        {clockTime(change.at)}
      </span>
    </div>
  );
}
