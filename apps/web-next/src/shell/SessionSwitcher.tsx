import { useAtomSet } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { useQuery } from "~/hooks/useCommand";
import { cn } from "~/lib/utils";
import { sessionDialogAtom } from "~/state/ui";
import { SessionMenuItems, StatusDot } from "./session/SessionMenu";

export function SessionSwitcher({
  session,
  character,
}: {
  readonly session: string;
  readonly character: string | null | undefined;
}) {
  const navigate = useNavigate();
  const setDialog = useAtomSet(sessionDialogAtom);
  const result = useQuery("session.list", {});
  const sessions = AsyncResult.isSuccess(result) ? result.value.output.sessions : [];
  const current = sessions.find((entry) => entry.name === session);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="gap-1.5 px-2" />}>
        <span className="font-mono text-xs">{session}</span>
        {character !== null && character !== undefined ? (
          <span className="text-xs text-muted-foreground">{character}</span>
        ) : null}
        <ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {current === undefined ? null : (
          <>
            <SessionMenuItems row={current} />
            <DropdownMenuSeparator />
          </>
        )}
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
              <StatusDot status={entry.status} />
              <span className="font-mono">{entry.name}</span>
              <span className="truncate text-muted-foreground">
                {entry.characterName ?? entry.preset}
              </span>
              <span className="ml-auto font-mono text-2xs text-muted-foreground">
                {entry.status === "ready" ? `r${entry.revision}` : entry.status}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => setDialog({ _tag: "Open" })}>
            <Plus />
            New session…
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
