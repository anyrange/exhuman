import { useAtomValue } from "@effect/atom-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { call } from "~/components/inspector/calls";
import { useCatalog } from "~/components/inspector/catalog";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { Hint } from "~/components/inspector/Feedback";
import { revealControl } from "~/components/inspector/panelScroll";
import { SectionControls, SectionFrame } from "~/components/inspector/SectionFrame";
import { useSectionRead, useSectionScope } from "~/components/inspector/scope";
import { useTouched } from "~/components/inspector/touched";
import { useAction } from "~/components/inspector/useAction";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { useCommand } from "~/hooks/useCommand";
import { outsideBySectionAtom } from "~/state/events";
import { changedItems, clothingValues, garmentOf, type Wardrobe } from "./clothing";
import { GarmentLibrary } from "./GarmentLibrary";
import { OutfitLibrary } from "./OutfitLibrary";
import { WornGarmentRow, wornControl } from "./WornGarmentRow";

const REGION_KEY = /^(.+)\/([^/]+)\/(?:color|fabric|fit\..+)$/;

function ClothingContent({
  wardrobe,
  session,
}: {
  readonly wardrobe: Wardrobe;
  readonly session: string;
}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).clothing;
  const touched = useTouched(
    useMemo(() => clothingValues(wardrobe), [wardrobe]),
    outside,
  );
  const garments = useCatalog("garments");
  const fabrics = useCatalog("fabrics").rows.map((fabric) => fabric.id);
  const removeAll = useAction("clothing:remove-all");
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [regions, setRegions] = useState<Readonly<Record<string, string>>>({});
  const root = useRef<HTMLDivElement>(null);
  const { items, shown } = wardrobe;
  const hidden = items.filter((item) => !item.visible).length;

  const openWorn = (id: string, region?: string) => {
    flushSync(() => {
      setOpen(id);
      if (region !== undefined) setRegions({ ...regions, [id]: region });
    });
    revealControl(root.current, wornControl(id));
  };

  return (
    <SectionControls
      root={root}
      outside={outside}
      touched={touched}
      names={changedItems(touched.latest, items)}
      onReveal={(reveal) => {
        const target = touched.latest.find((key) =>
          items.some((item) => key.startsWith(`${item.id}/`)),
        );
        if (target === undefined) return reveal();
        const [, id = target.split("/")[0] ?? "", region] = REGION_KEY.exec(target) ?? [];
        openWorn(id, region);
      }}
    >
      <ControlGroup
        title="Wearing"
        touched={touched.any.length > 0 ? outside?.seq : undefined}
        problem={removeAll.problem}
        meta={
          items.length === 0
            ? undefined
            : shown
              ? `outermost first${hidden > 0 ? `, ${hidden} hidden` : ""}`
              : "all clothing is hidden"
        }
        action={
          items.length === 0 ? undefined : (
            <Button
              variant="ghost"
              size="xs"
              disabled={removeAll.pending !== undefined}
              onClick={() => void removeAll.run(call("clothing.remove", { garment: "all" }))}
            >
              Take everything off
            </Button>
          )
        }
      >
        {items.length === 0 ? (
          <Hint>Nothing worn. Pick an outfit or add pieces from the library.</Hint>
        ) : (
          <ul className="flex flex-col">
            {items.map((item) => (
              <WornGarmentRow
                key={item.id}
                item={item}
                garment={garmentOf(item, garments.rows)}
                shown={shown}
                touched={touched}
                fabrics={fabrics}
                ranges={wardrobe.fitRanges}
                open={open === item.id}
                onOpenChange={(next) => setOpen(next ? item.id : undefined)}
                region={regions[item.id]}
                onRegion={(region) => setRegions({ ...regions, [item.id]: region })}
              />
            ))}
          </ul>
        )}
      </ControlGroup>
      <OutfitLibrary wardrobe={wardrobe} garments={garments} />
      <GarmentLibrary garments={garments} items={items} onOpenWorn={(id) => openWorn(id)} />
    </SectionControls>
  );
}

function ShowClothing({ shown }: { readonly shown: boolean }) {
  const { session } = useSectionScope();
  const { invoke, pending } = useCommand(`${session}:clothing:shown`);
  return (
    <Label className="flex items-center gap-2 text-xs font-normal">
      Show
      <Switch
        size="sm"
        aria-label="Show clothing"
        checked={shown}
        disabled={pending}
        onCheckedChange={(visible) =>
          void invoke("clothing.visible", { garment: "all", visible }, { session })
        }
      />
    </Label>
  );
}

export function ClothingSection({ session }: { readonly session: string }) {
  const read = useSectionRead("clothing.list", { regions: true }, session);
  const wardrobe = read.output;
  const worn = wardrobe?.items.length ?? 0;
  return (
    <SectionFrame
      sectionId="clothing"
      session={session}
      read={read}
      meta={wardrobe === undefined ? undefined : worn === 0 ? "nothing worn" : `${worn} worn`}
      actions={
        wardrobe !== undefined && worn > 0 ? <ShowClothing shown={wardrobe.shown} /> : undefined
      }
    >
      {wardrobe !== undefined ? <ClothingContent wardrobe={wardrobe} session={session} /> : null}
    </SectionFrame>
  );
}
