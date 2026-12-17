import { useState } from "react";
import { CatalogNotice } from "~/components/hair/controls/CatalogNotice";
import { useCatalog, type Catalog } from "~/components/hair/controls/catalog";
import { OptionTile } from "~/components/hair/controls/OptionTile";
import { ControlError } from "~/components/hair/controls/TouchMark";
import { useAction } from "~/components/hair/controls/useAction";
import { PanelGroup } from "~/shell/SectionPanel";
import { wornLook, type Garment, type Look, type Wardrobe } from "./clothing";
import { GarmentPicture } from "./GarmentPicture";

const PICTURED = 4;

function LookPicture({
  look,
  garments,
}: {
  readonly look: Look;
  readonly garments: ReadonlyArray<Garment>;
}) {
  const pieces = look.garments
    .flatMap((id) => garments.find((garment) => garment.id === id) ?? [])
    .toReversed()
    .slice(0, PICTURED);
  return (
    <span className="absolute inset-1.5 grid grid-cols-2 grid-rows-2 gap-1">
      {pieces.map((garment) => (
        <span
          key={garment.id}
          className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden"
        >
          <GarmentPicture garment={garment} />
        </span>
      ))}
    </span>
  );
}

export function OutfitLibrary({
  wardrobe,
  garments,
  session,
}: {
  readonly wardrobe: Wardrobe;
  readonly garments: Catalog<Garment>;
  readonly session: string;
}) {
  const looks = useCatalog(session, "looks");
  const action = useAction("clothing:look", session);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const current = wornLook(wardrobe.items, looks.rows);
  const names = new Map(garments.rows.map((garment) => [garment.id, garment.name]));
  return (
    <PanelGroup title="Outfits" meta="replace everything worn">
      <div className="flex flex-col gap-1.5">
        <CatalogNotice catalog={looks} what="outfits" />
        <div className="grid grid-cols-3 gap-1.5">
          {looks.rows.map((look) => (
            <OptionTile
              key={look.id}
              label={look.name}
              detail={`${look.garments.length} pieces`}
              title={look.garments.map((id) => names.get(id) ?? id).join(", ")}
              picture={<LookPicture look={look} garments={garments.rows} />}
              pictureClassName="aspect-[5/4]"
              selected={current?.id === look.id}
              pending={action.pending && chosen === look.id}
              onSelect={() => {
                if (action.pending) return;
                setChosen(look.id);
                void action.run("clothing.look", { look: look.id });
              }}
            />
          ))}
        </div>
        <ControlError message={action.error} />
      </div>
    </PanelGroup>
  );
}
