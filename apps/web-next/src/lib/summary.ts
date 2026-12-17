import * as Predicate from "effect/Predicate";

const TEXT_LIMIT = 32;

const shorten = (text: string) =>
  text.length <= TEXT_LIMIT ? text : `${text.slice(0, TEXT_LIMIT - 1)}…`;

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

// The daemon already stands in for values it finds too long to repeat.
const PRUNED = /^<(array|object|large)\b/;

const isScalar = (value: unknown) => value === null || typeof value !== "object";

const number = (value: number) =>
  Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);

// Short enough for one line among others; the full value belongs in the tooltip or the state view.
export const summariseValue = (value: unknown): string => {
  if (value === undefined || value === null || value === "") return "none";
  if (typeof value === "number") return number(value);
  if (typeof value === "string") {
    const pruned = PRUNED.exec(value)?.[1];
    if (pruned !== undefined) return pruned === "array" ? "a list" : "a group of values";
    return shorten(value);
  }
  if (Array.isArray(value)) {
    return value.length <= 3 && value.every(isScalar)
      ? `[${value.map(summariseValue).join(" ")}]`
      : counted(value.length, "item");
  }
  if (Predicate.isObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return "none";
    return entries.length <= 2 && entries.every(([, entry]) => isScalar(entry))
      ? entries.map(([key, entry]) => `${key}=${summariseValue(entry)}`).join(" ")
      : counted(entries.length, "value");
  }
  return String(value);
};

const PART_LIMIT = 4;

const pairs = (input: unknown): ReadonlyArray<string> => {
  if (!Predicate.isObject(input) || Array.isArray(input)) {
    return input === undefined || input === null ? [] : [summariseValue(input)];
  }
  return Object.entries(input).flatMap(([key, value]) =>
    key === "values" && Predicate.isObject(value) && !Array.isArray(value)
      ? pairs(value)
      : [`${key}=${summariseValue(value)}`],
  );
};

export const inputSummary = (input: unknown): string => {
  const parts = pairs(input);
  const rest = parts.length - PART_LIMIT;
  return rest > 0 ? `${parts.slice(0, PART_LIMIT).join(" ")} and ${rest} more` : parts.join(" ");
};
