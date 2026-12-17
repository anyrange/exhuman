import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import type { ErrorView } from "~/rpc/errors";

export function ErrorCallout({
  error,
  message,
}: {
  readonly error: ErrorView;
  readonly message: string;
}) {
  return (
    <Alert variant="destructive" data-error-tag={error.tag}>
      <TriangleAlert />
      <AlertTitle className="flex items-baseline gap-2">
        {error.title}
        <code className="font-mono text-2xs font-normal opacity-70">{error.tag}</code>
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-1.5 [&_p:not(:last-child)]:mb-0">
        <p>{message}</p>
        {error.issues.length > 0 ? (
          <ul className="flex flex-col gap-0.5 font-mono text-2xs">
            {error.issues.map((issue) => (
              <li key={`${issue.path}:${issue.message}`}>
                <span className="text-foreground">{issue.path === "" ? "input" : issue.path}</span>{" "}
                {issue.message}
              </li>
            ))}
          </ul>
        ) : null}
        {error.hint !== undefined ? <p className="text-muted-foreground">{error.hint}</p> : null}
      </AlertDescription>
    </Alert>
  );
}
