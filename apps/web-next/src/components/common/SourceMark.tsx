import { cn } from "~/lib/utils";
import type { Source } from "~/state/eventLog";

const COLORS: Record<Source, string> = {
  you: "bg-foreground",
  web: "bg-source-web",
  cli: "bg-source-cli",
  mcp: "bg-source-mcp",
  agent: "bg-source-mcp",
  daemon: "bg-muted-foreground",
};

const TEXT: Record<Source, string> = {
  you: "text-foreground",
  web: "text-source-web",
  cli: "text-source-cli",
  mcp: "text-source-mcp",
  agent: "text-source-mcp",
  daemon: "text-muted-foreground",
};

export function SourceMark({
  source,
  client,
  className,
}: {
  readonly source: Source;
  readonly client: string | null;
  readonly className?: string;
}) {
  const label = source === "you" ? "you" : (client ?? "daemon");
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 font-mono text-2xs",
        TEXT[source],
        className,
      )}
      title={client ?? "daemon"}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", COLORS[source])} />
      <span className="truncate">{label}</span>
    </span>
  );
}
