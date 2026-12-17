import { Search, X } from "lucide-react";
import type { ReactNode } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/components/ui/input-group";
import { TabsList, TabsTrigger } from "~/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

export function SearchField({
  label,
  value,
  onSearch,
}: {
  readonly label: string;
  readonly value: string;
  readonly onSearch: (value: string) => void;
}) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        aria-label={label}
        placeholder={label}
        className="[&::-webkit-search-cancel-button]:hidden"
        value={value}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.stopPropagation();
            onSearch("");
          }
        }}
      />
      {value !== "" ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label="Clear" onClick={() => onSearch("")}>
            <X />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

const ALL = "all";

export interface Filter {
  readonly name: string;
  readonly marked?: boolean;
}

export function FilterChips({
  label,
  filters,
  value,
  onFilter,
}: {
  readonly label: string;
  readonly filters: ReadonlyArray<Filter>;
  readonly value: string | undefined;
  readonly onFilter: (name: string | undefined) => void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      size="xs"
      spacing={0.5}
      className="-mx-1 w-full flex-wrap"
      value={[value ?? ALL]}
      onValueChange={([next]) => onFilter(next === ALL ? undefined : next)}
    >
      <ToggleGroupItem value={ALL}>All</ToggleGroupItem>
      {filters.map((filter) => (
        <ToggleGroupItem key={filter.name} value={filter.name}>
          {filter.name}
          {filter.marked === true ? (
            <span
              role="img"
              aria-label="has changes"
              className="size-1 shrink-0 rounded-full bg-tape"
            />
          ) : null}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function Toolbar({ children }: { readonly children: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 flex flex-col gap-1.5 border-b bg-card px-3 pt-1.5 pb-2">
      {children}
    </div>
  );
}

export interface ToolbarTab {
  readonly id: string;
  readonly label: string;
  readonly count?: number;
  readonly touched: boolean;
}

export function ToolbarTabs({ tabs }: { readonly tabs: ReadonlyArray<ToolbarTab> }) {
  return (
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
              role="img"
              aria-label="changed elsewhere"
              className="size-1.5 rounded-full bg-source-mcp"
            />
          ) : null}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

export function NoMatches({
  children,
  onClear,
}: {
  readonly children: ReactNode;
  readonly onClear: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-2 p-3 text-xs text-muted-foreground">
      {children}
      <button
        type="button"
        className="rounded-sm text-foreground underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={onClear}
      >
        Show all controls
      </button>
    </div>
  );
}
