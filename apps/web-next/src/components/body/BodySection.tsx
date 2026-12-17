import { useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import * as Result from "effect/Result";
import { PinOff } from "lucide-react";
import { useState } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { SourceMark } from "~/components/common/SourceMark";
import { Button } from "~/components/ui/button";
import { useCommand, useQuery } from "~/hooks/useCommand";
import { describeError, errorMessage } from "~/rpc/errors";
import { clockTime } from "~/lib/time";
import { lastOutsideChangeAtom, revisionAtom } from "~/state/events";
import { sectionForPath, type StateChange } from "~/state/eventLog";
import { PanelGroup, PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import { GenericSection } from "~/components/sections/GenericSection";
import { BodyRow } from "./BodyRow";
import { DetailRegionPanel, MuscleDefinitionPanel } from "./DetailRegionPanel";
import {
  decodeBodyParams,
  formatMeasure,
  groupControls,
  stepFor,
  type BodyControl,
  type BodyParams,
} from "./params";

const touchedIds = (change: StateChange | undefined) => {
  const ids = new Set<number>();
  for (const path of change?.changed ?? []) {
    const [top, id] = path.split(".");
    if (top === "targets" && id !== undefined) ids.add(Number(id));
  }
  return ids;
};

function OutsideChange({
  change,
  controls,
}: {
  readonly change: StateChange;
  readonly controls: ReadonlyArray<BodyControl>;
}) {
  const ids = touchedIds(change);
  const names = controls.filter((control) => ids.has(control.id)).map((control) => control.label);
  return (
    <div
      className="flex items-center gap-2 border-b bg-source-mcp/8 px-3 py-1.5 text-2xs"
      role="status"
    >
      <SourceMark source={change.source} client={change.client} className="shrink-0" />
      <span className="min-w-0 truncate">
        <code className="font-mono">{change.command}</code>
        {names.length > 0 ? (
          <span className="text-muted-foreground"> changed {names.join(", ")}</span>
        ) : null}
      </span>
      <span className="ml-auto shrink-0 font-mono text-muted-foreground">
        {clockTime(change.at)}
      </span>
    </div>
  );
}

function Diagnostics({ controls }: { readonly controls: ReadonlyArray<BodyControl> }) {
  return (
    <PanelGroup title="Diagnostics" meta="read only">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {controls.map((control) => (
          <div key={control.key} className="flex items-baseline justify-between gap-2 text-xs">
            <dt className="truncate text-muted-foreground">{control.label}</dt>
            <dd className="font-mono text-2xs">
              {formatMeasure(control.value, stepFor(control))}
              {control.unit !== "" ? (
                <span className="text-muted-foreground"> {control.unit}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </PanelGroup>
  );
}

function BodyContent({
  params,
  session,
  synced,
}: {
  readonly params: BodyParams;
  readonly session: string;
  readonly synced: boolean;
}) {
  const revision = useAtomValue(revisionAtom(session));
  const outside = useAtomValue(lastOutsideChangeAtom(session));
  const [mountedSeq] = useState(() => outside?.seq ?? 0);
  const fresh = outside !== undefined && outside.seq > mountedSeq ? outside : undefined;
  const touched = touchedIds(fresh);
  const editable = params.controls.filter((control) => control.readOnly !== true);
  const diagnostics = params.controls.filter((control) => control.readOnly === true);
  const bodyChange =
    outside !== undefined && outside.changed.some((path) => sectionForPath(path) === "body")
      ? outside
      : undefined;
  return (
    <>
      {bodyChange !== undefined ? (
        <OutsideChange change={bodyChange} controls={params.controls} />
      ) : null}
      {groupControls(editable).map((group) => {
        const pinned = group.controls.filter((control) => control.pinned).length;
        return (
          <PanelGroup
            key={group.name}
            title={group.name}
            meta={pinned > 0 ? `${pinned} pinned` : undefined}
          >
            <div className="flex flex-col">
              {group.controls.map((control) => (
                <BodyRow
                  key={control.key}
                  control={control}
                  session={session}
                  revision={revision}
                  synced={synced}
                  touchedSeq={
                    fresh !== undefined && touched.has(control.id) ? fresh.seq : undefined
                  }
                />
              ))}
            </div>
          </PanelGroup>
        );
      })}
      {params.detail?.breasts !== undefined ? (
        <DetailRegionPanel
          title="Breasts"
          region="breasts"
          detail={params.detail.breasts}
          session={session}
        />
      ) : null}
      {params.detail?.glutes !== undefined ? (
        <DetailRegionPanel
          title="Glutes"
          region="glutes"
          detail={params.detail.glutes}
          session={session}
        />
      ) : null}
      {params.detail?.muscleDefinition !== undefined ? (
        <MuscleDefinitionPanel definition={params.detail.muscleDefinition} />
      ) : null}
      {diagnostics.length > 0 ? <Diagnostics controls={diagnostics} /> : null}
    </>
  );
}

export function BodySection({ session }: { readonly session: string }) {
  const result = useQuery("body.params", {}, session);
  const unpin = useCommand("body:unpin-all");
  const decoded = AsyncResult.isSuccess(result) ? decodeBodyParams(result.value.output) : undefined;
  const params = decoded !== undefined && Result.isSuccess(decoded) ? decoded.success : undefined;
  const pinned = params?.pinnedCount ?? 0;

  if (decoded !== undefined && Result.isFailure(decoded)) {
    return (
      <GenericSection
        sectionId="body"
        session={session}
        notice={`body.params returned controls this panel cannot read: ${decoded.failure}`}
      />
    );
  }

  return (
    <SectionPanel
      title="Body"
      meta={
        params !== undefined
          ? `${params.controls.filter((control) => control.readOnly !== true).length} measurements, ${pinned} pinned`
          : undefined
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          disabled={pinned === 0 || unpin.pending}
          onClick={() => void unpin.invoke("body.unpin-all", {}, { session })}
        >
          <PinOff data-icon="inline-start" />
          Clear pins
        </Button>
      }
    >
      {AsyncResult.isFailure(result) ? (
        <div className="p-3">
          {(() => {
            const error = Cause.squash(result.cause);
            return error instanceof Error ? (
              <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
            ) : (
              <p className="text-xs text-destructive">{String(error)}</p>
            );
          })()}
        </div>
      ) : params === undefined ? (
        <PlaceholderRows count={8} />
      ) : (
        <BodyContent params={params} session={session} synced={!AsyncResult.isWaiting(result)} />
      )}
    </SectionPanel>
  );
}
