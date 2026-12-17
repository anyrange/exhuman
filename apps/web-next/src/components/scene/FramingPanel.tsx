import { useAtom, useAtomSet } from "@effect/atom-react";
import { labelOf, type CatalogEntry } from "~/components/pose/parts/catalog";
import { ChoiceGrid } from "~/components/pose/parts/ChoiceGrid";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { VIEWER_ID } from "~/components/viewport/Viewport";
import { PanelGroup } from "~/shell/SectionPanel";
import { viewportKey, viewportRequestAtom, viewportUpdateAtom } from "~/state/viewport";
import { framingOf, isAngle, isCrop, requestFor, type Framing } from "./framing";

export function FramingPanel({
  session,
  views,
  crops,
}: {
  readonly session: string;
  readonly views: ReadonlyArray<CatalogEntry>;
  readonly crops: ReadonlyArray<CatalogEntry>;
}) {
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
    <PanelGroup title="Framing" meta={framing === undefined ? "free camera" : "this viewport only"}>
      <div className="flex flex-col gap-2" data-control="scene-framing">
        <ChoiceGrid
          label="View angle"
          columns={4}
          value={framing?.angle}
          choices={views.map((view) => ({ id: view.id, label: labelOf(view) }))}
          onSelect={(angle) => {
            if (isAngle(angle)) frame({ angle });
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="scene-crop" className="text-xs">
            Crop
          </label>
          <Select
            value={framing?.crop ?? null}
            items={crops.map((crop) => ({ value: crop.id, label: labelOf(crop) }))}
            onValueChange={(crop) => {
              if (isCrop(crop)) frame({ crop });
            }}
          >
            <SelectTrigger id="scene-crop" size="sm" className="w-36">
              <SelectValue placeholder="Free camera" />
            </SelectTrigger>
            <SelectContent>
              {crops.map((crop) => (
                <SelectItem key={crop.id} value={crop.id}>
                  {labelOf(crop)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </PanelGroup>
  );
}
