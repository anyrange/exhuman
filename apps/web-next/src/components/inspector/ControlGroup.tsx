import { ChevronRight, RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { cn } from "~/lib/utils";
import { ProblemText } from "./Feedback";
import type { Problem } from "./problem";

export function GroupReset({
  label = "Reset",
  disabled = false,
  onReset,
}: {
  readonly label?: string;
  readonly disabled?: boolean;
  readonly onReset: () => void;
}) {
  return (
    <Button variant="ghost" size="xs" disabled={disabled} onClick={onReset}>
      <RotateCcw data-icon="inline-start" />
      {label}
    </Button>
  );
}

const LEVELS = {
  group: {
    root: "border-b px-3 py-1.5 last:border-b-0",
    title: "font-semibold",
    content: "pt-1 pb-1.5",
  },
  row: { root: "", title: "", content: "pb-1.5" },
} as const;

interface Choice {
  readonly open: boolean;
  readonly at: number;
}

// A change made elsewhere opens the group it landed in, until the person folds it again.
export const isOpen = (
  choice: Choice | undefined,
  defaultOpen: boolean,
  touched: number | undefined,
) =>
  choice !== undefined && choice.at >= (touched ?? 0)
    ? choice.open
    : defaultOpen || touched !== undefined;

export function ControlGroup({
  title,
  context,
  meta,
  action,
  problem,
  level = "group",
  defaultOpen = true,
  touched,
  children,
}: {
  readonly title: string;
  readonly context?: string | undefined;
  readonly meta?: ReactNode;
  readonly action?: ReactNode;
  readonly problem?: Problem | undefined;
  readonly level?: keyof typeof LEVELS;
  readonly defaultOpen?: boolean;
  readonly touched?: number | undefined;
  readonly children: ReactNode;
}) {
  const [choice, setChoice] = useState<Choice | undefined>(undefined);
  const open = isOpen(choice, defaultOpen, touched);
  const styles = LEVELS[level];
  const Heading = level === "group" ? "h2" : "h3";
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => setChoice({ open: next, at: touched ?? 0 })}
      render={
        <section
          aria-label={context === undefined ? title : `${context}, ${title}`}
          className={cn(
            "flex flex-col",
            styles.root,
            open &&
              level === "group" &&
              "[contain-intrinsic-size:auto_20rem] [content-visibility:auto]",
          )}
        />
      }
    >
      <div className="flex h-6 items-center gap-2">
        <Heading className="min-w-0 flex-1 text-xs">
          <CollapsibleTrigger
            data-touched-fold={touched !== undefined || undefined}
            className="relative -mx-1.5 flex h-6 w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronRight
              className={cn(
                "size-2.5 shrink-0 text-muted-foreground transition-transform",
                level === "group" && "absolute -left-0.5",
                open && "rotate-90",
              )}
            />
            <span className={cn("shrink-0", level === "group" && "pl-0.5", styles.title)}>
              {context !== undefined ? (
                <span className="font-normal text-muted-foreground">{context} / </span>
              ) : null}
              {title}
            </span>
            {meta !== undefined ? (
              <span className="min-w-0 truncate text-2xs font-normal text-muted-foreground">
                {meta}
              </span>
            ) : null}
          </CollapsibleTrigger>
        </Heading>
        {action}
      </div>
      <ProblemText problem={problem} />
      <CollapsibleContent className={styles.content}>{children}</CollapsibleContent>
    </Collapsible>
  );
}
