import type { ReactNode } from "react";
import { ScrollArea } from "~/components/ui/scroll-area";

export function SectionPanel({
  title,
  meta,
  actions,
  children,
}: {
  readonly title: string;
  readonly meta?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <h1 className="text-sm font-semibold tracking-tight">{title}</h1>
        {meta !== undefined ? (
          <div className="min-w-0 truncate text-2xs text-muted-foreground">{meta}</div>
        ) : null}
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col pb-6">{children}</div>
      </ScrollArea>
    </div>
  );
}

export function PanelGroup({
  title,
  meta,
  children,
}: {
  readonly title: string;
  readonly meta?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="flex flex-col border-b px-3 pt-2.5 pb-3 last:border-b-0">
      <h2 className="mb-1.5 flex items-baseline gap-2 text-xs font-semibold">
        {title}
        {meta !== undefined ? (
          <span className="text-2xs font-normal text-muted-foreground">{meta}</span>
        ) : null}
      </h2>
      {children}
    </section>
  );
}

export function PlaceholderRows({ count = 6 }: { readonly count?: number }) {
  return (
    <div className="flex flex-col gap-3 px-3 pt-3" aria-busy>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-1.5">
          <div className="h-3 w-28 rounded-sm bg-muted" />
          <div className="h-3.5 w-full rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
