import type { WornGarment } from "@exhuman/contracts";
import { EyeOff, Search } from "lucide-react";
import { useState } from "react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { CatalogNotice } from "~/components/hair/controls/CatalogNotice";
import type { Catalog } from "~/components/hair/controls/catalog";
import { OptionTile } from "~/components/hair/controls/OptionTile";
import { ControlError } from "~/components/hair/controls/TouchMark";
import { useAction } from "~/components/hair/controls/useAction";
import { byCategory, CATEGORIES, filterGarments, type Category, type Garment } from "./clothing";
import { GarmentPicture } from "./GarmentPicture";

const FILTERS = ["All", ...CATEGORIES] as const;

export function GarmentLibrary({
  garments,
  items,
  session,
  onOpenWorn,
}: {
  readonly garments: Catalog<Garment>;
  readonly items: ReadonlyArray<WornGarment>;
  readonly session: string;
  readonly onOpenWorn: (id: string) => void;
}) {
  const action = useAction("clothing:add", session);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [added, setAdded] = useState<
    | { readonly id: string; readonly name: string; readonly hidden: ReadonlyArray<string> }
    | undefined
  >(undefined);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");
  const groups = byCategory(filterGarments(garments.rows, search, category));
  const note = items.some((item) => item.id === added?.id) ? added : undefined;

  const add = async (garment: Garment) => {
    if (action.pending) return;
    setChosen(garment.id);
    setAdded(undefined);
    const exit = await action.run("clothing.add", { garment: garment.id });
    if (exit._tag === "Success") setAdded(exit.value.output);
  };

  return (
    <section className="flex flex-col" aria-label="Library">
      <div className="sticky top-0 z-10 flex flex-col gap-1.5 border-b bg-card px-3 pt-2.5 pb-2">
        <h2 className="flex items-baseline gap-2 text-xs font-semibold">
          Library
          <span className="text-2xs font-normal text-muted-foreground">
            {garments.rows.length} pieces
          </span>
        </h2>
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Find a garment"
            placeholder="Find a garment"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        <ToggleGroup
          size="sm"
          spacing={0}
          aria-label="Garment category"
          className="-mx-1 flex-wrap"
          value={[category]}
          onValueChange={([next]) => {
            const picked = FILTERS.find((entry) => entry === next);
            if (picked !== undefined) setCategory(picked);
          }}
        >
          {FILTERS.map((entry) => (
            <ToggleGroupItem key={entry} value={entry} className="rounded-sm px-1.5">
              {entry}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {note !== undefined ? (
          <p role="status" className="text-2xs text-muted-foreground">
            <span className="text-foreground">{note.name}</span> added
            {note.hidden.length > 0
              ? `, ${note.hidden.join(" and ")} hidden to make room`
              : ""}.{" "}
            <button
              type="button"
              className="underline underline-offset-2 outline-none hover:text-foreground focus-visible:text-foreground"
              onClick={() => onOpenWorn(note.id)}
            >
              Adjust
            </button>
          </p>
        ) : null}
        <ControlError message={action.error} />
      </div>
      <div className="flex flex-col gap-3 px-3 pt-2.5">
        <CatalogNotice catalog={garments} what="garments" />
        {groups.map((group) => (
          <div
            key={group.category}
            role="group"
            aria-label={group.category}
            className="flex flex-col gap-1.5"
          >
            {category === "All" ? (
              <p className="text-2xs text-muted-foreground">{group.category}</p>
            ) : null}
            <div className="grid grid-cols-3 gap-1.5">
              {group.garments.map((garment) => {
                const worn = items.find((item) => item.preset === garment.id);
                return (
                  <OptionTile
                    key={garment.id}
                    label={garment.name}
                    title={
                      worn === undefined ? `Add ${garment.name}` : `Worn. Adjust ${garment.name}`
                    }
                    picture={<GarmentPicture garment={garment} color={worn?.color ?? undefined} />}
                    pictureClassName="aspect-[5/4] p-1.5"
                    selected={worn?.visible === true}
                    mark={worn?.visible === false ? <EyeOff /> : undefined}
                    pending={action.pending && chosen === garment.id}
                    onSelect={() => {
                      if (worn === undefined) void add(garment);
                      else onOpenWorn(worn.id);
                    }}
                  />
                );
              })}
            </div>
          </div>
        ))}
        {garments.rows.length > 0 && groups.length === 0 ? (
          <p className="text-2xs text-muted-foreground">
            Nothing matches “{search}”{category === "All" ? "" : ` in ${category.toLowerCase()}`}.
          </p>
        ) : null}
      </div>
    </section>
  );
}
