import type { WornGarment } from "@exhuman/contracts";
import { EyeOff } from "lucide-react";
import { useState } from "react";
import { call } from "~/components/inspector/calls";
import type { Catalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { Hint, ProblemText } from "~/components/inspector/Feedback";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { FilterChips, SearchField } from "~/components/inspector/Toolbar";
import { useAction } from "~/components/inspector/useAction";
import { byCategory, CATEGORIES, filterGarments, type Category, type Garment } from "./clothing";
import { GarmentPicture } from "./GarmentPicture";

const FILTERS = CATEGORIES.map((name) => ({ name }));

export function GarmentLibrary({
  garments,
  items,
  onOpenWorn,
}: {
  readonly garments: Catalog<Garment>;
  readonly items: ReadonlyArray<WornGarment>;
  readonly onOpenWorn: (id: string) => void;
}) {
  const action = useAction("clothing:add");
  const [added, setAdded] = useState<
    | { readonly id: string; readonly name: string; readonly hidden: ReadonlyArray<string> }
    | undefined
  >(undefined);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | undefined>(undefined);
  const groups = byCategory(filterGarments(garments.rows, search, category ?? "All"));
  const note = items.some((item) => item.id === added?.id) ? added : undefined;
  const wornAs = (garment: string) => items.find((item) => item.preset === garment);

  const choose = async (garment: string) => {
    const worn = wornAs(garment);
    if (worn !== undefined) return onOpenWorn(worn.id);
    if (action.pending !== undefined) return;
    setAdded(undefined);
    const exit = await action.run(call("clothing.add", { garment }), garment);
    if (exit._tag === "Success") setAdded(exit.value.output);
  };

  return (
    <ControlGroup title="Library" meta={`${garments.rows.length} pieces`}>
      <div className="sticky top-0 z-10 -mx-3 flex flex-col gap-1.5 border-b bg-card px-3 pt-1 pb-2">
        <SearchField label="Find a garment" value={search} onSearch={setSearch} />
        <FilterChips
          label="Garment category"
          filters={FILTERS}
          value={category}
          onFilter={(next) => setCategory(CATEGORIES.find((entry) => entry === next))}
        />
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
        <ProblemText problem={action.problem} />
      </div>
      <div className="flex flex-col gap-2 pt-2">
        <CatalogNotice catalog={garments} what="garments" />
        {groups.map((group) => (
          <div key={group.category} className="flex flex-col gap-1">
            {category === undefined ? <p className="text-2xs">{group.category}</p> : null}
            <OptionGrid
              label={group.category}
              columns={3}
              picture="garment"
              options={group.garments.map((garment) => {
                const worn = wornAs(garment.id);
                return {
                  id: garment.id,
                  label: garment.name,
                  title:
                    worn === undefined ? `Add ${garment.name}` : `Worn. Adjust ${garment.name}`,
                  picture: <GarmentPicture garment={garment} color={worn?.color ?? undefined} />,
                  mark: worn?.visible === false ? <EyeOff /> : undefined,
                };
              })}
              value={new Set(items.flatMap((item) => (item.visible ? (item.preset ?? []) : [])))}
              pending={action.pending}
              disabled={action.problem?.unavailable === true}
              onSelect={(garment) => void choose(garment)}
            />
          </div>
        ))}
        {garments.rows.length > 0 && groups.length === 0 ? (
          <Hint>
            Nothing matches “{search.trim()}”
            {category === undefined ? "" : ` in ${category.toLowerCase()}`}.
          </Hint>
        ) : null}
      </div>
    </ControlGroup>
  );
}
