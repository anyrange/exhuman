import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { cn } from "~/lib/utils";

const LEVELS = {
  group: {
    root: "border-b last:border-b-0",
    trigger: "px-3 py-2.5 text-xs font-semibold",
    content: "px-3 pb-3",
  },
  row: {
    root: "",
    trigger: "-mx-1.5 w-[calc(100%+0.75rem)] rounded-md px-1.5 py-1 text-xs",
    content: "pb-1",
  },
} as const;

export function FoldGroup({
  title,
  meta,
  level = "group",
  defaultOpen = false,
  children,
}: {
  readonly title: string;
  readonly meta?: ReactNode;
  readonly level?: keyof typeof LEVELS;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  const styles = LEVELS[level];
  return (
    <Collapsible defaultOpen={defaultOpen} className={cn("group/fold", styles.root)}>
      <CollapsibleTrigger
        className={cn(
          "flex w-full items-center gap-1.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 [&[data-panel-open]>svg]:rotate-90",
          styles.trigger,
        )}
      >
        <ChevronRight className="size-3 shrink-0 text-muted-foreground transition-transform" />
        <span className="shrink-0">{title}</span>
        {meta !== undefined ? (
          <span className="min-w-0 truncate text-2xs font-normal text-muted-foreground">
            {meta}
          </span>
        ) : null}
      </CollapsibleTrigger>
      <CollapsibleContent className={styles.content}>{children}</CollapsibleContent>
    </Collapsible>
  );
}
