import { useAtom, useAtomSet } from "@effect/atom-react";
import { labelOf, useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { SelectRow } from "~/components/inspector/SelectRow";
import { VIEWER_ID, viewportKey, viewportRequestAtom, viewportUpdateAtom } from "~/state/viewport";
import { framingOf, isAngle, isCrop, requestFor, type Framing } from "./framing";

export function FramingPanel({ session }: { readonly session: string }) {
  const views = useCatalog("views");
  const crops = useCatalog("crops");
  const key = viewportKey(session, VIEWER_ID);
  const [request, setRequest] = useAtom(viewportRequestAtom(key));
  const update = useAtomSet(viewportUpdateAtom);
  const framing = framingOf(request);

  const frame = (change: Partial<Framing>) => {
    const next = requestFor(request, {
      angle: framing?.angle ?? "front",
      crop: framing?.crop ?? "full",
      ...change,
    });
    setRequest(next);
    update({ key, request: next });
  };

  return (
    <ControlGroup
      title="Framing"
      meta={framing === undefined ? "free camera" : "this viewport only"}
    >
      <CatalogNotice catalog={views} what="view angles" />
      <OptionGrid
        id="scene.angle"
        label="View angle"
        options={views.rows.map((view) => ({ id: view.id, label: labelOf(view) }))}
        value={framing?.angle}
        onSelect={(angle) => {
          if (isAngle(angle)) frame({ angle });
        }}
      />
      <SelectRow
        id="scene.crop"
        label="Crop"
        options={crops.rows.map((crop) => ({ id: crop.id, label: labelOf(crop) }))}
        value={framing?.crop ?? null}
        placeholder="Free camera"
        onSelect={(crop) => {
          if (isCrop(crop)) frame({ crop });
        }}
      />
    </ControlGroup>
  );
}
