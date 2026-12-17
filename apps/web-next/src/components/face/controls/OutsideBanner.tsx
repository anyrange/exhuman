import { SourceMark } from "~/components/common/SourceMark";
import { Button } from "~/components/ui/button";
import { clockTime } from "~/lib/time";
import type { StateChange } from "~/state/eventLog";

export const listNames = (names: ReadonlyArray<string>, limit = 2) =>
  names.length <= limit
    ? names.join(", ")
    : `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;

export function OutsideBanner({
  change,
  names,
  onShow,
}: {
  readonly change: StateChange;
  readonly names: ReadonlyArray<string>;
  readonly onShow?: (() => void) | undefined;
}) {
  return (
    <div
      role="status"
      className="flex min-h-7 items-center gap-2 border-b bg-source-mcp/8 px-3 text-2xs"
    >
      <SourceMark source={change.source} client={change.client} className="shrink-0" />
      <span className="min-w-0 truncate" title={names.join(", ")}>
        <code className="font-mono">{change.command}</code>
        {names.length > 0 ? (
          <span className="ml-1.5 text-muted-foreground">changed {listNames(names)}</span>
        ) : null}
      </span>
      <span className="ml-auto shrink-0 font-mono text-muted-foreground">
        {clockTime(change.at)}
      </span>
      {onShow !== undefined ? (
        <Button variant="outline" size="xs" onClick={onShow}>
          Show
        </Button>
      ) : null}
    </div>
  );
}
