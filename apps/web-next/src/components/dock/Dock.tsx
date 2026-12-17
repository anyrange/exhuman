import { useAtom, useAtomValue } from "@effect/atom-react";
import { PanelBottomClose, PanelBottomOpen } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Toggle } from "~/components/ui/toggle";
import { cn } from "~/lib/utils";
import { eventLogAtom } from "~/state/events";
import { dockAtom, type DockTab } from "~/state/ui";
import { ActivityFeed, ActivityRow, activityFor, readsFor } from "./ActivityFeed";
import { HistoryList } from "./HistoryList";
import { Snapshots } from "./Snapshots";

const isTab = (value: unknown): value is DockTab =>
  value === "activity" || value === "history" || value === "snapshots";

export function Dock({ session }: { readonly session: string }) {
  const [dock, setDock] = useAtom(dockAtom);
  const log = useAtomValue(eventLogAtom);
  const entries = activityFor(log, session);
  const reads = readsFor(log, session).length;
  const latest = entries[0];
  const errors = entries.filter((entry) => !entry.ok).length;
  return (
    <Tabs
      value={dock.tab}
      onValueChange={(tab) => {
        if (isTab(tab)) setDock({ ...dock, open: true, tab });
      }}
      className={cn(
        "flex min-h-0 flex-col gap-0 border-t bg-card",
        dock.open ? "h-[clamp(180px,30vh,300px)]" : "h-9",
      )}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-1.5">
        <TabsList variant="line" className="h-8">
          <TabsTrigger value="activity" className="text-xs">
            Activity
            {errors > 0 ? (
              <span className="ml-1 font-mono text-2xs text-destructive">{errors}</span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs">
            History
          </TabsTrigger>
          <TabsTrigger value="snapshots" className="text-xs">
            Snapshots
          </TabsTrigger>
        </TabsList>
        {!dock.open && latest !== undefined ? (
          <ol aria-label="Latest command" className="min-w-0 flex-1 overflow-hidden">
            <ActivityRow entry={latest} dense />
          </ol>
        ) : (
          <span className="flex-1" />
        )}
        {dock.open && dock.tab === "activity" && reads > 0 ? (
          <Toggle
            size="sm"
            pressed={dock.reads}
            title="Successful reads by other clients"
            onPressedChange={(next) => setDock({ ...dock, reads: next })}
          >
            Show {reads} {reads === 1 ? "read" : "reads"}
          </Toggle>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={dock.open ? "Collapse panel" : "Expand panel"}
          onClick={() => setDock({ ...dock, open: !dock.open })}
        >
          {dock.open ? <PanelBottomClose /> : <PanelBottomOpen />}
        </Button>
      </div>
      {dock.open ? (
        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="activity">
            <ActivityFeed session={session} withReads={dock.reads} />
          </TabsContent>
          <TabsContent value="history">
            <HistoryList session={session} />
          </TabsContent>
          <TabsContent value="snapshots">
            <Snapshots session={session} />
          </TabsContent>
        </ScrollArea>
      ) : null}
    </Tabs>
  );
}
