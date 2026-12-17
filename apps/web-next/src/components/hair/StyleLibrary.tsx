import { useState } from "react";
import { call } from "~/components/inspector/calls";
import { useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { ControlGroup } from "~/components/inspector/ControlGroup";
import { Hint, ProblemText, TouchFlash } from "~/components/inspector/Feedback";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { SwitchRow } from "~/components/inspector/SwitchRow";
import { SearchField } from "~/components/inspector/Toolbar";
import { useAction } from "~/components/inspector/useAction";
import { HairGlyph } from "./HairGlyph";
import { styleGroups, styleName, type HairParams } from "./hair";

const SEARCH_FROM = 13;
const UNTINTED = "#6f6259";

export function StyleLibrary({
  params,
  touched,
}: {
  readonly params: HairParams;
  readonly touched: number | undefined;
}) {
  const catalog = useCatalog("hairstyles");
  const action = useAction("hair:style");
  const [keepColor, setKeepColor] = useState(false);
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const groups = styleGroups(
    catalog.rows.filter((style) => `${style.name} ${style.id}`.toLowerCase().includes(needle)),
  );
  const tint = params.color ?? UNTINTED;

  const choose = (style: string) => {
    if (action.pending !== undefined) return;
    void action.run(
      call("hair.set", {
        style,
        ...(keepColor && style !== "none" && params.color !== null ? { color: params.color } : {}),
      }),
      style,
    );
  };

  return (
    <ControlGroup title="Style" meta={styleName(params)} touched={touched}>
      <div className="relative flex flex-col gap-2" data-control="style">
        <TouchFlash seq={touched} />
        {catalog.rows.length >= SEARCH_FROM ? (
          <SearchField label="Find a hairstyle" value={search} onSearch={setSearch} />
        ) : null}
        <CatalogNotice catalog={catalog} what="hairstyles" />
        {groups.map((group, index) => (
          <div key={group.title} className="relative flex flex-col gap-1">
            <p className="flex gap-2 text-2xs">
              {group.title}
              <span className="text-muted-foreground">{group.note}</span>
            </p>
            <OptionGrid
              label={group.title}
              picture="bust"
              options={[
                ...(index === 0 && needle === ""
                  ? [
                      {
                        id: "none",
                        label: "No hair",
                        picture: <HairGlyph cut="none" color={tint} />,
                      },
                    ]
                  : []),
                ...group.styles.map((style) => ({
                  id: style.id,
                  label: style.name,
                  title: style.id,
                  picture: (
                    <HairGlyph cut={style.id} color={keepColor ? tint : (style.color ?? tint)} />
                  ),
                })),
              ]}
              value={params.style.id ?? undefined}
              pending={action.pending}
              disabled={action.problem?.unavailable === true}
              onSelect={choose}
            />
          </div>
        ))}
        {needle !== "" && groups.length === 0 ? (
          <Hint>No hairstyle matches “{search.trim()}”.</Hint>
        ) : null}
        <ProblemText problem={action.problem} />
      </div>
      {params.color !== null ? (
        <SwitchRow
          id="hair.keep-color"
          label={`Keep ${params.color} when changing style`}
          checked={keepColor}
          onChange={setKeepColor}
        />
      ) : null}
    </ControlGroup>
  );
}
