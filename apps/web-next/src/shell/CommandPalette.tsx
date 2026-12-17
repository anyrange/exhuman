import { useAtom } from "@effect/atom-react";
import {
  allCommands,
  findCommand,
  type AnyCommand,
  type KnownCommandName,
} from "@exhuman/contracts";
import { ArrowLeft } from "lucide-react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { ScrollArea } from "~/components/ui/scroll-area";
import { CommandRunner } from "~/forms/CommandRunner";
import { paletteAtom } from "~/state/ui";

const GROUP_LABELS: Record<string, string> = {
  session: "Session",
  history: "History",
  snapshot: "Snapshots",
  batch: "Batch",
  state: "State",
  body: "Body",
  face: "Face, skin and eyes",
  hair: "Hair",
  clothing: "Clothing",
  pose: "Pose",
  scene: "Scene",
  output: "Output",
  daemon: "Daemon",
  meta: "Help",
};

const ORDER = [
  "body",
  "face",
  "hair",
  "clothing",
  "pose",
  "scene",
  "output",
  "history",
  "snapshot",
  "session",
  "state",
  "batch",
  "daemon",
  "meta",
];

const paletteCommands = allCommands.filter((command) => command.runsIn !== "cli");

const grouped = ORDER.map((group) => ({
  group,
  commands: paletteCommands.filter((command) => command.group === group),
})).filter((entry) => entry.commands.length > 0);

function CommandRow({ command }: { readonly command: AnyCommand }) {
  return (
    <>
      <code className="w-36 shrink-0 font-mono text-xs">{command.name}</code>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{command.summary}</span>
      {command.readOnly ? <Badge variant="outline">read</Badge> : null}
      {command.scope === "daemon" ? <Badge variant="outline">daemon</Badge> : null}
    </>
  );
}

function CommandForm({
  command,
  session,
  onBack,
}: {
  readonly command: AnyCommand;
  readonly session: string | undefined;
  readonly onBack: () => void;
}) {
  return (
    <div className="flex max-h-[min(78vh,720px)] min-h-0 flex-col">
      <header className="flex items-start gap-2 border-b px-3 py-2.5">
        <Button variant="ghost" size="icon-sm" aria-label="Back to commands" onClick={onBack}>
          <ArrowLeft />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <DialogTitle className="flex items-center gap-2 font-mono text-sm">
            {command.name}
            {command.readOnly ? (
              <Badge variant="outline">read only</Badge>
            ) : (
              <Badge variant="secondary">undoable</Badge>
            )}
            {command.mcp ? <Badge variant="outline">MCP tool</Badge> : null}
          </DialogTitle>
          <DialogDescription className="text-xs">{command.summary}</DialogDescription>
          {command.description !== undefined ? (
            <p className="mt-1 text-2xs leading-snug whitespace-pre-line text-muted-foreground">
              {command.description}
            </p>
          ) : null}
        </div>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          <CommandRunner
            key={command.name}
            command={command}
            session={command.scope === "session" ? session : undefined}
            site={`palette:${command.name}`}
          />
        </div>
      </ScrollArea>
    </div>
  );
}

export function CommandPalette({ session }: { readonly session: string | undefined }) {
  const [palette, setPalette] = useAtom(paletteAtom);
  const command = palette.command === undefined ? undefined : findCommand(palette.command);
  return (
    <Dialog
      open={palette.open}
      onOpenChange={(open) => setPalette({ open, command: open ? palette.command : undefined })}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[10vh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-2xl"
      >
        {command !== undefined ? (
          <CommandForm
            command={command}
            session={session}
            onBack={() => setPalette({ open: true, command: undefined })}
          />
        ) : (
          <Command loop className="rounded-none bg-popover">
            <DialogTitle className="sr-only">Commands</DialogTitle>
            <DialogDescription className="sr-only">
              Search every command the daemon understands and run it with a generated form.
            </DialogDescription>
            <CommandInput placeholder="Search commands" />
            <CommandList className="max-h-[min(60vh,560px)]">
              <CommandEmpty>No command matches.</CommandEmpty>
              {grouped.map(({ group, commands }) => (
                <CommandGroup key={group} heading={GROUP_LABELS[group] ?? group}>
                  {commands.map((entry) => (
                    <CommandItem
                      key={entry.name}
                      value={entry.name}
                      keywords={[entry.summary, group]}
                      onSelect={() =>
                        setPalette({ open: true, command: entry.name as KnownCommandName })
                      }
                    >
                      <CommandRow command={entry} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        )}
      </DialogContent>
    </Dialog>
  );
}
