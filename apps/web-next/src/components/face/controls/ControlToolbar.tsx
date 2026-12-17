import { Search, X } from "lucide-react";
import type { ReactNode } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group";
import { TabsList, TabsTrigger } from "~/components/ui/tabs";
import { cn } from "~/lib/utils";

export interface ToolbarTab {
  readonly id: string;
  readonly label: string;
  readonly count?: number;
  readonly touched: boolean;
}

export interface ToolbarGroup {
  readonly name: string;
  readonly marked: boolean;
}

function GroupChip({
  name,
  active,
  marked,
  onPick,
}: {
  readonly name: string;
  readonly active: boolean;
  readonly marked: boolean;
  readonly onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onPick}
      className={cn(
        "flex h-5 items-center gap-1 rounded-sm px-1.5 text-2xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
        active &&
          "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
      )}
    >
      {name}
      {marked ? (
        <span aria-label="has changes" className="size-1 shrink-0 rounded-full bg-tape" />
      ) : null}
    </button>
  );
}

export function ControlToolbar({
  tabs,
  query,
  onQuery,
  searchLabel,
  trailing,
  groups,
  group,
  onGroup,
  banner,
}: {
  readonly tabs: ReadonlyArray<ToolbarTab>;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly searchLabel: string;
  readonly trailing?: ReactNode;
  readonly groups: ReadonlyArray<ToolbarGroup>;
  readonly group: string | undefined;
  readonly onGroup: (group: string | undefined) => void;
  readonly banner?: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-20 bg-card">
      <div className="flex flex-col gap-1.5 border-b px-3 pt-1 pb-2">
        <TabsList variant="line" className="w-full">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tab.label}
              {tab.count !== undefined ? (
                <span className="font-mono text-[0.625rem] font-normal text-muted-foreground">
                  {tab.count}
                </span>
              ) : null}
              {tab.touched ? (
                <span
                  aria-label="changed elsewhere"
                  className="size-1.5 rounded-full bg-source-mcp"
                />
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="flex items-center gap-1.5">
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={searchLabel}
              placeholder={searchLabel}
              className="[&::-webkit-search-cancel-button]:hidden"
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query !== "") {
                  event.stopPropagation();
                  onQuery("");
                }
              }}
            />
            {query !== "" ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Clear" onClick={() => onQuery("")}>
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          {trailing !== undefined ? (
            <div className="flex shrink-0 items-center gap-1.5 *:shrink-0">{trailing}</div>
          ) : null}
        </div>
        {groups.length > 1 && query === "" ? (
          <div
            role="group"
            aria-label="Regions"
            className="-mx-1 flex flex-wrap gap-x-0.5 gap-y-0.5"
          >
            <GroupChip
              name="All"
              active={group === undefined}
              marked={false}
              onPick={() => onGroup(undefined)}
            />
            {groups.map((entry) => (
              <GroupChip
                key={entry.name}
                name={entry.name}
                active={entry.name === group}
                marked={entry.marked}
                onPick={() => onGroup(entry.name === group ? undefined : entry.name)}
              />
            ))}
          </div>
        ) : null}
      </div>
      {banner}
    </div>
  );
}
