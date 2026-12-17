import { useAtom } from "@effect/atom-react";
import { TriangleAlert, X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "~/components/ui/button";
import { toastsAtom, type Toast } from "~/state/toasts";

function ToastCard({
  toast,
  onDismiss,
}: {
  readonly toast: Toast;
  readonly onDismiss: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, 7000);
    return () => clearTimeout(timer);
  }, [onDismiss]);
  return (
    <li
      role="alert"
      className="pointer-events-auto flex w-80 items-start gap-2 rounded-lg border bg-popover p-2.5 text-xs shadow-lg ring-1 ring-destructive/25"
      data-error-tag={toast.error.tag}
    >
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-baseline gap-2">
          <span className="font-medium">{toast.error.title}</span>
          <code className="truncate font-mono text-2xs text-muted-foreground">{toast.command}</code>
        </div>
        <p className="leading-snug text-muted-foreground">{toast.message}</p>
        {toast.error.issues.slice(0, 3).map((issue) => (
          <p key={`${issue.path}:${issue.message}`} className="font-mono text-2xs">
            {issue.path === "" ? "input" : issue.path} {issue.message}
          </p>
        ))}
        {toast.error.hint !== undefined ? (
          <p className="text-2xs text-muted-foreground">{toast.error.hint}</p>
        ) : null}
      </div>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
        <X />
      </Button>
    </li>
  );
}

export function Toasts() {
  const [toasts, setToasts] = useAtom(toastsAtom);
  if (toasts.length === 0) return null;
  return (
    <ol
      aria-label="Notifications"
      className="pointer-events-none fixed top-12 right-3 z-50 flex flex-col gap-2"
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          onDismiss={() => setToasts((current) => current.filter((entry) => entry.id !== toast.id))}
        />
      ))}
    </ol>
  );
}
