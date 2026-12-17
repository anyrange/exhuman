import { jsonSchema, type AnyCommand, type JsonSchema } from "@exhuman/contracts";
import * as Predicate from "effect/Predicate";

export type ScalarKind = "number" | "integer" | "string" | "boolean" | "color";

export type FieldSpec =
  | (FieldBase & {
      readonly kind: "number" | "integer";
      readonly min?: number;
      readonly max?: number;
    })
  | (FieldBase & { readonly kind: "string"; readonly suggestions: ReadonlyArray<string> })
  | (FieldBase & { readonly kind: "color"; readonly alternatives: ReadonlyArray<string> })
  | (FieldBase & { readonly kind: "boolean" })
  | (FieldBase & { readonly kind: "enum"; readonly options: ReadonlyArray<string> })
  | (FieldBase & {
      readonly kind: "list";
      readonly item: ScalarKind;
      readonly min?: number;
      readonly max?: number;
    })
  | (FieldBase & { readonly kind: "tuple"; readonly items: ReadonlyArray<ScalarKind> })
  | (FieldBase & {
      readonly kind: "assignments";
      readonly value: ScalarKind | "mixed";
      readonly min?: number;
      readonly max?: number;
    })
  | (FieldBase & { readonly kind: "json" });

export interface FieldBase {
  readonly key: string;
  readonly label: string;
  readonly required: boolean;
  readonly description?: string;
  readonly defaultValue?: unknown;
}

export type FieldKind = FieldSpec["kind"];

const HEX_COLOR = "^#[0-9a-fA-F]{6}$";
const SAFE_LIMIT = Number.MAX_SAFE_INTEGER;

const asSchema = (value: unknown): JsonSchema | undefined =>
  Predicate.isObject(value) && !Array.isArray(value) ? value : undefined;

const asList = (value: unknown): ReadonlyArray<JsonSchema> =>
  Array.isArray(value)
    ? value.flatMap((entry: unknown): ReadonlyArray<JsonSchema> => {
        const schema = asSchema(entry);
        return schema === undefined ? [] : [schema];
      })
    : [];

const members = (schema: JsonSchema) => [...asList(schema.anyOf), ...asList(schema.oneOf)];

const bound = (value: unknown) =>
  typeof value === "number" && Math.abs(value) < SAFE_LIMIT ? value : undefined;

const range = (schema: JsonSchema) => {
  const min = bound(schema.minimum) ?? bound(schema.exclusiveMinimum);
  const max = bound(schema.maximum) ?? bound(schema.exclusiveMaximum);
  return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
};

const literals = (schema: JsonSchema): ReadonlyArray<string> | undefined => {
  if (Array.isArray(schema.enum)) return schema.enum.map(String);
  if ("const" in schema) return [String(schema.const)];
  return undefined;
};

export const scalarKind = (schema: JsonSchema | undefined): ScalarKind | undefined => {
  if (schema === undefined) return undefined;
  if (schema.type === "string" && schema.pattern === HEX_COLOR) return "color";
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
      return "integer";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    default:
      return undefined;
  }
};

export const humanize = (key: string) => {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_.]+/g, " ")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const fieldFor = (key: string, schema: JsonSchema, required: boolean): FieldSpec => {
  const description = Predicate.isString(schema.description) ? schema.description : undefined;
  const base: FieldBase = {
    key,
    label: humanize(key),
    required,
    ...(description !== undefined ? { description } : {}),
    ...("default" in schema ? { defaultValue: schema.default } : {}),
  };
  const options = literals(schema);
  if (options !== undefined) return { ...base, kind: "enum", options };

  const union = members(schema);
  if (union.length > 0) {
    const constants = union.flatMap((member) => literals(member) ?? []);
    const kinds = new Set(union.filter((member) => literals(member) === undefined).map(scalarKind));
    if (kinds.size === 1 && kinds.has("color")) {
      return { ...base, kind: "color", alternatives: constants };
    }
    if (kinds.size === 0 && constants.length > 0)
      return { ...base, kind: "enum", options: constants };
    if (kinds.size === 1 && kinds.has("string")) {
      return { ...base, kind: "string", suggestions: constants };
    }
    return { ...base, kind: "json" };
  }

  const scalar = scalarKind(schema);
  if (scalar === "number" || scalar === "integer")
    return { ...base, kind: scalar, ...range(schema) };
  if (scalar === "boolean") return { ...base, kind: "boolean" };
  if (scalar === "color") return { ...base, kind: "color", alternatives: [] };
  if (scalar === "string") return { ...base, kind: "string", suggestions: [] };

  if (schema.type === "array") {
    const prefix = asList(schema.prefixItems);
    if (prefix.length > 0) {
      const items = prefix.map(scalarKind);
      return items.every((item) => item !== undefined && item !== "boolean")
        ? { ...base, kind: "tuple", items: items.flatMap((item) => item ?? []) }
        : { ...base, kind: "json" };
    }
    const itemSchema = asSchema(schema.items);
    const item = scalarKind(itemSchema);
    return item !== undefined && item !== "boolean" && itemSchema !== undefined
      ? { ...base, kind: "list", item, ...range(itemSchema) }
      : { ...base, kind: "json" };
  }

  if (schema.type === "object" && schema.properties === undefined) {
    const values = asSchema(schema.additionalProperties);
    if (values !== undefined) {
      const valueMembers = members(values);
      const kinds = new Set((valueMembers.length > 0 ? valueMembers : [values]).map(scalarKind));
      const [only] = kinds;
      const value = kinds.has(undefined) ? undefined : kinds.size === 1 ? only : "mixed";
      if (value !== undefined) {
        return { ...base, kind: "assignments", value, ...(kinds.size === 1 ? range(values) : {}) };
      }
    }
  }
  return { ...base, kind: "json" };
};

export const fieldsOfSchema = (root: JsonSchema): ReadonlyArray<FieldSpec> => {
  const properties = asSchema(root.properties) ?? {};
  const required = new Set(Array.isArray(root.required) ? root.required.map(String) : []);
  return Object.entries(properties).map(([key, value]) =>
    fieldFor(key, asSchema(value) ?? {}, required.has(key)),
  );
};

export const commandFields = (command: AnyCommand): ReadonlyArray<FieldSpec> =>
  fieldsOfSchema(jsonSchema(command.input));
