import { LASH_DEFAULTS, type CommandOutput, type GroomControl } from "@exhuman/contracts";
import type { CatalogRow } from "./controls/catalog";
import type { Swatch } from "./controls/ColorField";
import type { Values } from "./controls/useTouched";

export type HairParams = CommandOutput<"hair.params">;
export type Hairstyle = CatalogRow<"hairstyles">;
export type Zone = "all" | "fringe" | "sides" | "back";

export const ZONES: ReadonlyArray<{ readonly id: Zone; readonly label: string }> = [
  { id: "all", label: "Whole" },
  { id: "fringe", label: "Fringe" },
  { id: "sides", label: "Sides" },
  { id: "back", label: "Back" },
];

export const humanize = (key: string) => {
  const words = key
    .replace(/[-_]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

interface GroomSpec {
  readonly label: string;
  readonly group: "Strands" | "Finish" | "Motion";
  readonly unit: string;
  readonly step?: number;
  readonly hybridOnly?: boolean;
}

const GROOM: Readonly<Record<string, GroomSpec>> = {
  length: { label: "Length", group: "Strands", unit: "%" },
  volume: { label: "Volume", group: "Strands", unit: "%" },
  curl: { label: "Curl", group: "Strands", unit: "%" },
  part: { label: "Sweep", group: "Strands", unit: "%" },
  hold: { label: "Root hold", group: "Motion", unit: "%" },
  density: { label: "Strand count", group: "Strands", unit: "", step: 100 },
  width: { label: "Thickness", group: "Strands", unit: "%" },
  coverage: { label: "Coverage", group: "Strands", unit: "%", hybridOnly: true },
  clump: { label: "Clumping", group: "Strands", unit: "%" },
  frizz: { label: "Frizz", group: "Strands", unit: "%" },
  gloss: { label: "Gloss", group: "Finish", unit: "%" },
  roots: { label: "Dark roots", group: "Finish", unit: "%" },
  tips: { label: "Light tips", group: "Finish", unit: "%" },
  stiffness: { label: "Stiffness", group: "Motion", unit: "%" },
  damping: { label: "Damping", group: "Motion", unit: "%" },
  wind: { label: "Wind", group: "Motion", unit: "%" },
  friction: { label: "Surface friction", group: "Motion", unit: "%", hybridOnly: true },
};

export const groomSpec = (key: string) => {
  const spec = GROOM[key];
  return {
    label: spec?.label ?? humanize(key),
    unit: spec?.unit ?? "",
    step: spec?.step ?? 1,
    hybridOnly: spec?.hybridOnly ?? false,
  };
};

export interface GroomGroup {
  readonly name: "Shape" | GroomSpec["group"] | "Other";
  readonly controls: ReadonlyArray<GroomControl>;
}

export const groomGroups = (controls: ReadonlyArray<GroomControl>): ReadonlyArray<GroomGroup> => {
  const nameOf = (control: GroomControl) =>
    control.zoned ? "Shape" : (GROOM[control.key]?.group ?? "Other");
  return (["Shape", "Strands", "Finish", "Motion", "Other"] as const).flatMap((name) => {
    const own = controls.filter((control) => nameOf(control) === name);
    return own.length === 0 ? [] : [{ name, controls: own }];
  });
};

export interface ZoneValue {
  readonly value: number | null;
  readonly inherited: number | null;
  readonly overridden: boolean;
}

const zoneRecord = (
  params: HairParams,
  zone: Exclude<Zone, "all">,
): Readonly<Record<string, number | null>> => params.zones?.[zone] ?? {};

export const zoneValue = (params: HairParams, zone: Zone, control: GroomControl): ZoneValue => {
  if (zone === "all") return { value: control.value, inherited: null, overridden: false };
  const own = zoneRecord(params, zone)[control.key] ?? null;
  return {
    value: own ?? control.value,
    inherited: control.value,
    overridden: own !== null && own !== control.value,
  };
};

export const overriddenZones = (params: HairParams): ReadonlySet<Zone> =>
  new Set(
    ZONES.map((zone) => zone.id).filter((zone) =>
      params.groom.some((control) => control.zoned && zoneValue(params, zone, control).overridden),
    ),
  );

export interface StyleGroup {
  readonly title: string;
  readonly note: string;
  readonly styles: ReadonlyArray<Hairstyle>;
}

export const styleGroups = (styles: ReadonlyArray<Hairstyle>): ReadonlyArray<StyleGroup> =>
  [
    {
      title: "Studio grooms",
      note: "come with their own color",
      styles: styles.filter((style) => style.source !== "procedural"),
    },
    {
      title: "Procedural cuts",
      note: "keep the current color",
      styles: styles.filter((style) => style.source === "procedural"),
    },
  ].filter((group) => group.styles.length > 0);

export const styleName = (params: HairParams) =>
  params.style.id === "none" ? "No hair" : (params.style.name ?? params.style.id ?? "Custom");

export const hairValues = (params: HairParams): Values => ({
  style: params.style.id,
  color: params.color,
  rootColor: params.rootColor,
  renderMode: params.renderMode,
  ...Object.fromEntries(
    params.groom.map((control) => [`groom.all.${control.key}`, control.value] as const),
  ),
  ...Object.fromEntries(
    (["fringe", "sides", "back"] as const).flatMap((zone) =>
      Object.entries(zoneRecord(params, zone)).map(
        ([key, value]) => [`groom.${zone}.${key}`, value] as const,
      ),
    ),
  ),
  "brows.color": params.brows.color,
  "brows.density": params.brows.density,
  "brows.length": params.brows.length,
  "brows.softness": params.brows.softness,
  "lashes.shape": params.lashes.shape,
  ...Object.fromEntries(
    Object.entries(params.lashes.values).map(([key, value]) => [`lashes.${key}`, value] as const),
  ),
});

const PLAIN: Readonly<Record<string, string>> = {
  style: "style",
  color: "hair color",
  rootColor: "root color",
  renderMode: "strand rendering",
};

export const changeLabels = (keys: ReadonlyArray<string>): ReadonlyArray<string> => {
  const told = keys.includes("style") ? keys.filter((key) => !key.startsWith("groom.")) : keys;
  return told.map((key) => {
    const plain = PLAIN[key];
    if (plain !== undefined) return plain;
    const [area, part = "", name = ""] = key.split(".");
    if (area === "groom") {
      const label = groomSpec(name).label.toLowerCase();
      return part === "all" ? label : `${part} ${label}`;
    }
    return `${area === "brows" ? "brow" : "lash"} ${humanize(part).toLowerCase()}`;
  });
};

const LASHES: Readonly<Record<string, string>> = {
  UpperLength: "Upper length",
  LowerLength: "Lower length",
  FibreWidth: "Fiber width",
  Melanin: "Darkness",
  Redness: "Redness",
};

export const lashLabel = (key: string) => LASHES[key] ?? humanize(key);

export const lashDefault = (key: string): number | undefined =>
  key in LASH_DEFAULTS ? LASH_DEFAULTS[key as keyof typeof LASH_DEFAULTS] : undefined;

export const HAIR_SWATCHES: ReadonlyArray<Swatch> = [
  { color: "#14110f", name: "Black" },
  { color: "#2b1d16", name: "Darkest brown" },
  { color: "#452b21", name: "Dark brown" },
  { color: "#6a4430", name: "Chestnut" },
  { color: "#8f6344", name: "Light brown" },
  { color: "#b98d5c", name: "Dark blonde" },
  { color: "#d9b882", name: "Blonde" },
  { color: "#ece0c8", name: "Platinum" },
  { color: "#7a2f1c", name: "Auburn" },
  { color: "#b2532a", name: "Copper" },
  { color: "#8c8a88", name: "Grey" },
  { color: "#e8e8e6", name: "White" },
  { color: "#7d1f33", name: "Burgundy" },
  { color: "#c86f8c", name: "Rose" },
  { color: "#2f5d73", name: "Teal" },
  { color: "#5b4a86", name: "Violet" },
];
