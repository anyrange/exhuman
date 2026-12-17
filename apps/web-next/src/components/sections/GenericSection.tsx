import { findCommand, type KnownCommandName } from "@exhuman/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { ChevronRight } from "lucide-react";
import { lazy, Suspense } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { ValueView } from "~/components/common/ValueView";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { useQuery } from "~/hooks/useCommand";
import { describeError, errorMessage } from "~/rpc/errors";
import { PanelGroup, PlaceholderRows, SectionBody, SectionPanel } from "~/shell/SectionPanel";
import { sectionById } from "~/shell/sections";

const CommandRunner = lazy(() =>
  import("~/forms/CommandRunner").then((module) => ({ default: module.CommandRunner })),
);

function ParamsView({
  name,
  session,
}: {
  readonly name: KnownCommandName;
  readonly session: string;
}) {
  const result = useQuery(name, {}, session);
  if (AsyncResult.isFailure(result)) {
    const error = Cause.squash(result.cause);
    return error instanceof Error ? (
      <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
    ) : null;
  }
  if (!AsyncResult.isSuccess(result)) return <PlaceholderRows count={4} />;
  return <ValueView value={result.value.output} />;
}

function CommandCard({
  name,
  session,
  open,
}: {
  readonly name: KnownCommandName;
  readonly session: string;
  readonly open: boolean;
}) {
  const command = findCommand(name);
  if (command === undefined) return null;
  return (
    <Collapsible defaultOpen={open} className="group/command border-b last:border-b-0">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-accent/60">
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[open]/command:rotate-90" />
        <code className="font-mono text-xs">{command.name}</code>
        {command.readOnly ? <Badge variant="secondary">read</Badge> : null}
        <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
          {command.summary}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pt-1 pb-3">
        <Suspense fallback={<PlaceholderRows count={2} />}>
          <CommandRunner
            command={command}
            session={session}
            site={`section:${command.name}`}
            compact
          />
        </Suspense>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function GenericSection({
  sectionId,
  session,
  notice,
}: {
  readonly sectionId: string;
  readonly session: string;
  readonly notice?: string;
}) {
  const section = sectionById(sectionId);
  if (section === undefined) return null;
  return (
    <SectionPanel title={section.label} meta={`${section.commands.length} commands`}>
      <SectionBody>
        {notice !== undefined ? (
          <div className="p-3 pb-0">
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          </div>
        ) : null}
        {section.params !== undefined ? (
          <PanelGroup
            title="Current values"
            meta={<code className="font-mono">{section.params}</code>}
          >
            <ParamsView name={section.params} session={session} />
          </PanelGroup>
        ) : null}
        <div className="flex flex-col">
          {section.commands.map((name, index) => (
            <CommandCard key={name} name={name} session={session} open={index === 0} />
          ))}
        </div>
      </SectionBody>
    </SectionPanel>
  );
}
