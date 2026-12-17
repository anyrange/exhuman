import { useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { GenericSection } from "~/components/sections/GenericSection";
import { describeError, errorMessage, UnexpectedOutput } from "~/rpc/errors";
import { PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import type { SectionId } from "~/state/eventLog";
import { revisionAtom } from "~/state/events";
import { SectionSyncContext } from "./sync";

const failureIn = (result: AsyncResult.AsyncResult<unknown, unknown>): unknown =>
  AsyncResult.isFailure(result) ? Cause.squash(result.cause) : undefined;

export function ReadFailure({ error }: { readonly error: unknown }) {
  return (
    <div className="p-3">
      {error instanceof Error ? (
        <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
      ) : (
        <p className="text-xs text-destructive">{String(error)}</p>
      )}
    </div>
  );
}

// Reads that the section cannot decode fall back to the generic command forms,
// so an output drift never locks a person out of the commands.
export function SectionFrame({
  sectionId,
  title,
  meta,
  session,
  actions,
  reads,
  synced,
  children,
}: {
  readonly sectionId: SectionId;
  readonly title: string;
  readonly meta?: ReactNode;
  readonly session: string;
  readonly actions?: ReactNode;
  readonly reads: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>>;
  readonly synced: boolean;
  readonly children: ReactNode;
}) {
  const revision = useAtomValue(revisionAtom(session));
  const failures = reads.map(failureIn).filter((error) => error !== undefined);
  const unreadable = failures.find((error) => error instanceof UnexpectedOutput);
  if (unreadable !== undefined) {
    return (
      <GenericSection
        sectionId={sectionId}
        session={session}
        notice={`${unreadable.command} returned something this panel cannot read: ${unreadable.detail}`}
      />
    );
  }
  return (
    <SectionSyncContext value={{ session, revision, synced }}>
      <SectionPanel title={title} meta={meta} actions={actions}>
        {failures.length > 0 ? (
          <ReadFailure error={failures[0]} />
        ) : reads.every((result) => AsyncResult.isSuccess(result)) ? (
          children
        ) : (
          <PlaceholderRows count={8} />
        )}
      </SectionPanel>
    </SectionSyncContext>
  );
}
