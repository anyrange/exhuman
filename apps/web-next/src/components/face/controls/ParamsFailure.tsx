import * as Cause from "effect/Cause";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { GenericSection } from "~/components/sections/GenericSection";
import { describeError, errorMessage, UnexpectedOutput } from "~/rpc/errors";
import { SectionPanel } from "~/shell/SectionPanel";

export function ParamsFailure({
  cause,
  sectionId,
  title,
  session,
}: {
  readonly cause: Cause.Cause<unknown>;
  readonly sectionId: string;
  readonly title: string;
  readonly session: string;
}) {
  const error = Cause.squash(cause);
  if (error instanceof UnexpectedOutput) {
    return (
      <GenericSection
        sectionId={sectionId}
        session={session}
        notice={`${error.command} returned controls this panel cannot read, so every command is shown as a form: ${error.detail}`}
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
