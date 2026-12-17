import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useQuery } from "~/hooks/useCommand";
import { PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import { outsideBySectionAtom, revisionAtom } from "~/state/events";
import { BrowsPanel } from "./BrowsPanel";
import { ColorPanel } from "./ColorPanel";
import { OutsideNote } from "./controls/OutsideNote";
import { SectionFailure } from "./controls/SectionFailure";
import { useTouched } from "./controls/useTouched";
import { GroomPanel } from "./GroomPanel";
import { changeLabels, hairValues, styleName, type HairParams } from "./hair";
import { LashesPanel } from "./LashesPanel";
import { StyleLibrary } from "./StyleLibrary";

function HairContent({
  params,
  session,
  synced,
}: {
  readonly params: HairParams;
  readonly session: string;
  readonly synced: boolean;
}) {
  const revision = useAtomValue(revisionAtom(session));
  const outside = useAtomValue(outsideBySectionAtom(session)).hair;
  const values = hairValues(params);
  const touched = useTouched(values, JSON.stringify(values), outside);
  const shared = { params, session, sync: { revision, synced }, touched };
  return (
    <>
      {outside !== undefined ? (
        <OutsideNote change={outside} names={changeLabels(touched.keys)} />
      ) : null}
      <StyleLibrary params={params} session={session} touched={touched.at("style")} />
      {params.color !== null ? <ColorPanel {...shared} color={params.color} /> : null}
      {params.groom.length > 0 ? <GroomPanel {...shared} /> : null}
      <BrowsPanel {...shared} />
      <LashesPanel {...shared} />
    </>
  );
}

export function HairSection({ session }: { readonly session: string }) {
  const result = useQuery("hair.params", {}, session);
  if (AsyncResult.isFailure(result)) {
    return <SectionFailure sectionId="hair" title="Hair" session={session} cause={result.cause} />;
  }
  const params = AsyncResult.isSuccess(result) ? result.value.output : undefined;
  return (
    <SectionPanel title="Hair" meta={params !== undefined ? styleName(params) : undefined}>
      {params === undefined ? (
        <PlaceholderRows count={8} />
      ) : (
        <HairContent params={params} session={session} synced={!AsyncResult.isWaiting(result)} />
      )}
    </SectionPanel>
  );
}
