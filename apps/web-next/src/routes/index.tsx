import { createFileRoute, Link } from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { Plus } from "lucide-react";
import { useState } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { Button } from "~/components/ui/button";
import { useQuery } from "~/hooks/useCommand";
import { describeError, errorMessage } from "~/rpc/errors";
import { OpenSessionDialog } from "~/shell/SessionSwitcher";
import { StatusMenu } from "~/shell/StatusMenu";
import { ThemeToggle, Wordmark } from "~/shell/TopBar";

function Sessions() {
  const result = useQuery("session.list", {});
  const [opening, setOpening] = useState(false);
  const sessions = AsyncResult.isSuccess(result) ? result.value.output.sessions : [];
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] bg-background">
      <header className="flex h-10 items-center gap-1 border-b bg-card px-2">
        <Wordmark />
        <div className="flex-1" />
        <StatusMenu />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 py-10">
        <div className="flex items-baseline justify-between">
          <h1 className="text-base font-semibold tracking-tight">Sessions</h1>
          <Button size="sm" variant="outline" onClick={() => setOpening(true)}>
            <Plus data-icon="inline-start" />
            Open session
          </Button>
        </div>
        {AsyncResult.isFailure(result)
          ? (() => {
              const error = Cause.squash(result.cause);
              return error instanceof Error ? (
                <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
              ) : null;
            })()
          : null}
        <ul className="flex flex-col overflow-hidden rounded-lg border bg-card">
          {sessions.map((session) => (
            <li key={session.name} className="border-b last:border-b-0">
              <Link
                to="/s/$session/body"
                params={{ session: session.name }}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-3 px-3 py-2 hover:bg-accent/60"
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="font-mono text-sm">{session.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {session.characterName ?? session.preset}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">{session.status}</span>
                <span className="font-mono text-2xs text-muted-foreground">
                  rev {session.revision}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Sessions live in the daemon. The <code className="font-mono">exh</code> CLI, MCP agents
          and this page all edit the same ones.
        </p>
      </main>
      <OpenSessionDialog open={opening} onOpenChange={setOpening} />
    </div>
  );
}

export const Route = createFileRoute("/")({ component: Sessions });
