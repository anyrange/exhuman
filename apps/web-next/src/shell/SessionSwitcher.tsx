import { findCommand } from "@exhuman/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Predicate from "effect/Predicate";
import { AsyncResult } from "effect/reactivity";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { CommandRunner } from "~/forms/CommandRunner";
import { useQuery } from "~/hooks/useCommand";
import { cn } from "~/lib/utils";

const STATUS_DOT: Record<string, string> = {
  ready: "bg-success",
  starting: "bg-warning",
  parked: "bg-muted-foreground/50",
  crashed: "bg-destructive",
  closed: "bg-muted-foreground/30",
};

export function OpenSessionDialog({
  open,
  onOpenChange,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const command = findCommand("session.open");
  if (command === undefined) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Open a session</DialogTitle>
          <DialogDescription>
            Start a character from a preset, or resume a parked session by its name.
          </DialogDescription>
        </DialogHeader>
        <CommandRunner
          command={command}
          session={undefined}
          site="session.open"
          submitLabel="Open"
          compact
          onDone={(output) => {
            if (Predicate.isObject(output) && "name" in output && typeof output.name === "string") {
              onOpenChange(false);
              void navigate({ to: "/s/$session/body", params: { session: output.name } });
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function SessionSwitcher({
  session,
  character,
}: {
  readonly session: string;
  readonly character: string | null | undefined;
}) {
  const navigate = useNavigate();
  const result = useQuery("session.list", {});
  const [opening, setOpening] = useState(false);
  const sessions = AsyncResult.isSuccess(result) ? result.value.output.sessions : [];
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="gap-1.5 px-2" />}>
          <span className="font-mono text-xs">{session}</span>
          {character !== null && character !== undefined ? (
            <span className="text-xs text-muted-foreground">{character}</span>
          ) : null}
          <ChevronDown data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Sessions</DropdownMenuLabel>
            {sessions.map((entry) => (
              <DropdownMenuItem
                key={entry.name}
                onClick={() =>
                  void navigate({ to: "/s/$session/body", params: { session: entry.name } })
                }
                className={cn(entry.name === session && "bg-accent/60")}
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    STATUS_DOT[entry.status] ?? "bg-muted-foreground",
                  )}
                />
                <span className="font-mono">{entry.name}</span>
                <span className="truncate text-muted-foreground">
                  {entry.characterName ?? entry.preset}
                </span>
                <span className="ml-auto font-mono text-2xs text-muted-foreground">
                  {entry.status === "ready" ? `r${entry.revision}` : entry.status}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setOpening(true)}>
              <Plus />
              Open session
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <OpenSessionDialog open={opening} onOpenChange={setOpening} />
    </>
  );
}
