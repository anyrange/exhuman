import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";

export function FoldGroup({
  title,
  meta,
  defaultOpen = false,
  children,
}: {
  readonly title: string;
  readonly meta?: ReactNode;
  readonly defaultOpen?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <Collapsible
      defaultOpen={defaultOpen}
      render={<section className="group/fold flex flex-col border-b last:border-b-0" />}
    >
      <h2 className="text-xs font-semibold">
        <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset">
          {title}
          {meta !== undefined ? (
            <span className="min-w-0 truncate text-2xs font-normal text-muted-foreground">
              {meta}
            </span>
          ) : null}
          <ChevronRight className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-data-open/fold:rotate-90" />
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className="px-3 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}
