import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { useCatalog } from "~/components/hair/controls/catalog";
import { OutsideNote } from "~/components/hair/controls/OutsideNote";
import { SectionFailure } from "~/components/hair/controls/SectionFailure";
import { ControlError } from "~/components/hair/controls/TouchMark";
import { useAction } from "~/components/hair/controls/useAction";
import { useTouched } from "~/components/hair/controls/useTouched";
import { useQuery } from "~/hooks/useCommand";
import { PanelGroup, PlaceholderRows, SectionPanel } from "~/shell/SectionPanel";
import { outsideBySectionAtom, revisionAtom } from "~/state/events";
import { changedItems, clothingValues, garmentOf, type Wardrobe } from "./clothing";
import { GarmentLibrary } from "./GarmentLibrary";
import { OutfitLibrary } from "./OutfitLibrary";
import { WornGarmentRow, wornRowId } from "./WornGarmentRow";

function ClothingContent({
  wardrobe,
  session,
  synced,
}: {
  readonly wardrobe: Wardrobe;
  readonly session: string;
  readonly synced: boolean;
}) {
  const revision = useAtomValue(revisionAtom(session));
  const outside = useAtomValue(outsideBySectionAtom(session)).clothing;
  const values = clothingValues(wardrobe);
  const touched = useTouched(values, JSON.stringify(values), outside);
  const garments = useCatalog(session, "garments");
  const fabrics = useCatalog(session, "fabrics").rows.map((fabric) => fabric.id);
  const removeAll = useAction("clothing:remove-all", session);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const { items, shown } = wardrobe;
  const hidden = items.filter((item) => !item.visible).length;

  const openWorn = (id: string) => {
    setOpen(id);
    document.getElementById(wornRowId(id))?.scrollIntoView({ block: "start" });
  };

  return (
    <>
      {outside !== undefined ? (
        <OutsideNote change={outside} names={changedItems(touched.keys, items)} />
      ) : null}
      <PanelGroup
        title="Wearing"
        meta={
          items.length === 0
            ? undefined
            : shown
              ? `outermost first${hidden > 0 ? `, ${hidden} hidden` : ""}`
              : "all clothing is hidden"
        }
      >
        {items.length === 0 ? (
          <p className="text-2xs text-muted-foreground">
            Nothing worn. Pick an outfit or add pieces from the library.
          </p>
        ) : (
          <>
            <ul className="flex flex-col">
              {items.map((item) => (
                <WornGarmentRow
                  key={item.id}
                  item={item}
                  garment={garmentOf(item, garments.rows)}
                  shown={shown}
                  session={session}
                  sync={{ revision, synced }}
                  touched={touched}
                  touchedTick={touched.under(`${item.id}/`)}
                  fabrics={fabrics}
                  ranges={wardrobe.fitRanges}
                  open={open === item.id}
                  onOpenChange={(next) => setOpen(next ? item.id : undefined)}
                />
              ))}
            </ul>
            <div className="flex flex-col items-start gap-1 pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={removeAll.pending}
                onClick={() => void removeAll.run("clothing.remove", { garment: "all" })}
              >
                Take everything off
              </Button>
              <ControlError message={removeAll.error} />
            </div>
          </>
        )}
      </PanelGroup>
      <OutfitLibrary wardrobe={wardrobe} garments={garments} session={session} />
      <GarmentLibrary garments={garments} items={items} session={session} onOpenWorn={openWorn} />
    </>
  );
}

function ShowClothing({ shown, session }: { readonly shown: boolean; readonly session: string }) {
  const action = useAction("clothing:shown", session);
  return (
    <Label className="flex items-center gap-2 text-xs font-normal">
      {action.error !== undefined ? (
        <span
          role="alert"
          className="max-w-40 truncate text-2xs text-destructive"
          title={action.error}
        >
          {action.error}
        </span>
      ) : null}
      Show
      <Switch
        size="sm"
        aria-label="Show clothing"
        checked={shown}
        disabled={action.pending}
        onCheckedChange={(visible) =>
          void action.run("clothing.visible", { garment: "all", visible })
        }
      />
    </Label>
  );
}

export function ClothingSection({ session }: { readonly session: string }) {
  const result = useQuery("clothing.list", { regions: true }, session);
  if (AsyncResult.isFailure(result)) {
    return (
      <SectionFailure
        sectionId="clothing"
        title="Clothing"
        session={session}
        cause={result.cause}
      />
    );
  }
  const wardrobe = AsyncResult.isSuccess(result) ? result.value.output : undefined;
  return (
    <SectionPanel
      title="Clothing"
      meta={
        wardrobe === undefined
          ? undefined
          : wardrobe.items.length === 0
            ? "nothing worn"
            : `${wardrobe.items.length} worn`
      }
      actions={
        wardrobe !== undefined && wardrobe.items.length > 0 ? (
          <ShowClothing shown={wardrobe.shown} session={session} />
        ) : undefined
      }
    >
      {wardrobe === undefined ? (
        <PlaceholderRows count={8} />
      ) : (
        <ClothingContent
          wardrobe={wardrobe}
          session={session}
          synced={!AsyncResult.isWaiting(result)}
        />
      )}
    </SectionPanel>
  );
}
