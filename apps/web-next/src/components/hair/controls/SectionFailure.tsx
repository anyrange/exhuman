import * as Cause from "effect/Cause";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { GenericSection } from "~/components/sections/GenericSection";
import { describeError, errorMessage, UnexpectedOutput } from "~/rpc/errors";
import type { ClientError } from "~/rpc/errors";
import { SectionPanel } from "~/shell/SectionPanel";

export function SectionFailure({
  sectionId,
  title,
  session,
  cause,
}: {
  readonly sectionId: string;
  readonly title: string;
  readonly session: string;
  readonly cause: Cause.Cause<ClientError>;
}) {
  const error = Cause.squash(cause);
  if (error instanceof UnexpectedOutput) {
    return (
      <GenericSection
        sectionId={sectionId}
        session={session}
        notice={`${error.command} returned values this panel cannot read: ${error.detail}`}
      />
    );
  }
  return (
    <SectionPanel title={title}>
      <div className="p-3">
        {error instanceof Error ? (
          <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
        ) : (
          <p className="text-xs text-destructive">{String(error)}</p>
        )}
      </div>
    </SectionPanel>
  );
}
