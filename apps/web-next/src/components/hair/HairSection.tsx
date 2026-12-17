import { useAtomValue } from "@effect/atom-react";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead } from "~/components/inspector/scope";
import { joinTouched, useTouched } from "~/components/inspector/touched";
import { outsideBySectionAtom } from "~/state/events";
import { BrowsPanel } from "./BrowsPanel";
import { ColorPanel } from "./ColorPanel";
import { GroomPanel } from "./GroomPanel";
import {
  changeLabels,
  hairValues,
  LASH_DYE,
  styleName,
  ZONES,
  type HairParams,
  type Zone,
} from "./hair";
import { lashDye, LashesPanel } from "./LashesPanel";
import { StyleLibrary } from "./StyleLibrary";

const LOOK = { path: "look", depth: 3 };

function HairContent({
  params,
  session,
}: {
  readonly params: HairParams;
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).hair;
  const look = useSectionRead("state.get", LOOK, session);
  const dye = look.output === undefined ? undefined : lashDye(look.output.value);
  const touched = joinTouched(
    useTouched(
      useMemo(() => hairValues(params), [params]),
      outside,
    ),
    useTouched(
      useMemo(() => ({ [LASH_DYE]: dye ?? null }), [dye]),
      outside,
    ),
  );
  const [zone, setZone] = useState<Zone>("all");
  const shared = { params, touched };
  return (
    <SectionControls
      outside={outside}
      touched={touched}
      names={changeLabels(touched.latest)}
      onReveal={(reveal, key) => {
        const [area, part] = key.split(".");
        const next = ZONES.find((entry) => entry.id === part)?.id;
        if (area === "groom" && next !== undefined) flushSync(() => setZone(next));
        reveal();
      }}
    >
      <StyleLibrary params={params} touched={touched.at("style")} />
      {params.color !== null ? <ColorPanel {...shared} color={params.color} /> : null}
      {params.groom.length > 0 ? <GroomPanel {...shared} zone={zone} onZone={setZone} /> : null}
      <BrowsPanel {...shared} />
      <LashesPanel {...shared} dye={{ color: dye, confirmed: look.confirmed, session }} />
    </SectionControls>
  );
}

export function HairSection({ session }: { readonly session: string }) {
  const read = useSectionRead("hair.params", {}, session);
  return (
    <SectionFrame
      sectionId="hair"
      session={session}
      read={read}
      meta={read.output === undefined ? undefined : styleName(read.output)}
    >
      {read.output !== undefined ? <HairContent params={read.output} session={session} /> : null}
    </SectionFrame>
  );
}
