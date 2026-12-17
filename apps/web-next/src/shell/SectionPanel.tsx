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
        <h1 className="shrink-0 text-sm font-semibold tracking-tight">{title}</h1>
        {meta !== undefined ? (
          <div className="min-w-0 truncate text-2xs text-muted-foreground">{meta}</div>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div>
      </header>
      {children}
    </div>
  );
}

export function SectionBody({
  banner,
  children,
}: {
  readonly banner?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      {banner}
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col pb-6">{children}</div>
      </ScrollArea>
    </>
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
        <div
          key={index}
          className="grid grid-cols-[7.5rem_minmax(0,1fr)_4.25rem_1.25rem] items-center gap-x-1.5"
        >
          <div className="h-3 w-4/5 rounded-sm bg-muted" />
          <div className="h-3 rounded-[3px] bg-muted" />
          <div className="h-5 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
