import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";

export function ControlGroup({
  title,
  context,
  meta,
  reset,
  error,
  children,
}: {
  readonly title: string;
  readonly context?: string | undefined;
  readonly meta?: ReactNode;
  readonly reset?: { readonly label: string; readonly run: () => void } | undefined;
  readonly error?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-label={context === undefined ? title : `${context}, ${title}`}
      className="flex flex-col border-b px-3 pt-2 pb-2.5 [contain-intrinsic-size:auto_20rem] [content-visibility:auto] last:border-b-0"
    >
      <div className="mb-1 flex h-5 items-center gap-2">
        <h2 className="text-xs font-semibold">
          {context !== undefined ? (
            <span className="font-normal text-muted-foreground">{context} / </span>
          ) : null}
          {title}
        </h2>
        {meta !== undefined ? (
          <span className="min-w-0 truncate text-2xs text-muted-foreground">{meta}</span>
        ) : null}
        {reset !== undefined ? (
          <div className="ml-auto">
            <Button variant="ghost" size="xs" onClick={reset.run}>
              <RotateCcw data-icon="inline-start" />
              {reset.label}
            </Button>
          </div>
        ) : null}
      </div>
      {children}
      {error !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
