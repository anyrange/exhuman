import { useAtomSet } from "@effect/atom-react";
import { CircleStop, RotateCcw, Save, Trash2 } from "lucide-react";
import { DropdownMenuGroup, DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { useCommand } from "~/hooks/useCommand";
import { cn } from "~/lib/utils";
import { sessionDialogAtom } from "~/state/ui";
import type { SessionRow } from "./sessions";

const STATUS_DOT: Readonly<Record<SessionRow["status"], string>> = {
  ready: "bg-success",
  starting: "bg-warning",
  parked: "bg-muted-foreground/50",
  crashed: "bg-destructive",
  closed: "bg-muted-foreground/30",
};

export function StatusDot({ status }: { readonly status: SessionRow["status"] }) {
  return <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[status])} />;
}

/** What can be done to a session as a whole, for the switcher and the sessions page. */
export function SessionMenuItems({ row }: { readonly row: SessionRow }) {
  const { name: session, preset } = row;
  const setDialog = useAtomSet(sessionDialogAtom);
  const { invoke, pending } = useCommand(`${session}:close`);
  const live = row.status === "ready";
  return (
    <DropdownMenuGroup>
      <DropdownMenuItem disabled={!live} onClick={() => setDialog({ _tag: "Save", session })}>
        <Save />
        Save project…
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!live}
        onClick={() => setDialog({ _tag: "Reset", session, preset })}
      >
        <RotateCcw />
        Reset…
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!live || pending}
        onClick={() => void invoke("session.close", { name: session })}
      >
        <CircleStop />
        Close
        <span className="ml-auto text-2xs text-muted-foreground">Kept on disk</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        variant="destructive"
        onClick={() => setDialog({ _tag: "Delete", session })}
      >
        <Trash2 />
        Delete…
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
}
