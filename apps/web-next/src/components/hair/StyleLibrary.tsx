import { Search } from "lucide-react";
import { useState } from "react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { PanelGroup } from "~/shell/SectionPanel";
import { useCatalog } from "./controls/catalog";
import { CatalogNotice } from "./controls/CatalogNotice";
import { OptionTile } from "./controls/OptionTile";
import { ControlError } from "./controls/TouchMark";
import { useAction } from "./controls/useAction";
import { HairGlyph } from "./HairGlyph";
import { styleGroups, styleName, type HairParams } from "./hair";

const SEARCH_FROM = 13;
const UNTINTED = "#6f6259";

export function StyleLibrary({
  params,
  session,
  touched,
}: {
  readonly params: HairParams;
  readonly session: string;
  readonly touched: number | undefined;
}) {
  const catalog = useCatalog(session, "hairstyles");
  const action = useAction("hair:style", session);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const [keepColor, setKeepColor] = useState(false);
  const [search, setSearch] = useState("");
  const pending = action.pending ? chosen : undefined;
  const needle = search.trim().toLowerCase();
  const groups = styleGroups(
    catalog.rows.filter((style) => `${style.name} ${style.id}`.toLowerCase().includes(needle)),
  );
  const tint = params.color ?? UNTINTED;

  const choose = (style: string) => {
    if (action.pending) return;
    setChosen(style);
    void action.run("hair.set", {
      style,
      ...(keepColor && style !== "none" && params.color !== null ? { color: params.color } : {}),
    });
  };

  return (
    <PanelGroup title="Style" meta={styleName(params)}>
      <div className="relative flex flex-col gap-3" data-control="hair.style">
        {catalog.rows.length >= SEARCH_FROM ? (
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label="Find a hairstyle"
              placeholder="Find a hairstyle"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </InputGroup>
        ) : null}
        <CatalogNotice catalog={catalog} what="hairstyles" />
        {groups.map((group, index) => (
          <div
            key={group.title}
            role="group"
            aria-label={group.title}
            className="flex flex-col gap-1.5"
          >
            <p className="text-2xs text-muted-foreground">
              {group.title} <span className="opacity-70">· {group.note}</span>
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {index === 0 && needle === "" ? (
                <OptionTile
                  label="No hair"
                  picture={<HairGlyph cut="none" color={tint} />}
                  pictureClassName="h-15 pt-1"
                  selected={params.style.id === "none"}
                  pending={pending === "none"}
                  touched={params.style.id === "none" ? touched : undefined}
                  onSelect={() => choose("none")}
                />
              ) : null}
              {group.styles.map((style) => (
                <OptionTile
                  key={style.id}
                  label={style.name}
                  title={style.id}
                  picture={
                    <HairGlyph cut={style.id} color={keepColor ? tint : (style.color ?? tint)} />
                  }
                  pictureClassName="h-15 pt-1"
                  selected={params.style.id === style.id}
                  pending={pending === style.id}
                  touched={params.style.id === style.id ? touched : undefined}
                  onSelect={() => choose(style.id)}
                />
              ))}
            </div>
          </div>
        ))}
        {needle !== "" && groups.length === 0 ? (
          <p className="text-2xs text-muted-foreground">No hairstyle matches “{search}”.</p>
        ) : null}
        <ControlError message={action.error} />
        {params.color !== null ? (
          <Label className="relative flex items-center gap-2 text-2xs font-normal text-muted-foreground">
            <Switch size="sm" checked={keepColor} onCheckedChange={setKeepColor} />
            Keep {params.color} when changing style
          </Label>
        ) : null}
      </div>
    </PanelGroup>
  );
}
