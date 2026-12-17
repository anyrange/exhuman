import type { JsonSchema } from "@exhuman/contracts";
import * as Predicate from "effect/Predicate";

const asSchema = (value: unknown): JsonSchema | undefined =>
  Predicate.isObject(value) && !Array.isArray(value) ? value : undefined;

const resolve = (schema: JsonSchema, root: JsonSchema): JsonSchema => {
  const ref = schema.$ref;
  if (!Predicate.isString(ref)) return schema;
  const name = ref.split("/").at(-1) ?? "";
  return asSchema(asSchema(root.$defs)?.[name]) ?? {};
};

const sampleString = (schema: JsonSchema) => {
  const pattern = Predicate.isString(schema.pattern) ? schema.pattern : "";
  if (pattern.includes("0-9a-f]{16}")) return "0000000000000000";
  if (pattern.startsWith("^#")) return "#808080";
  if (schema.format === "date-time") return new Date(0).toISOString();
  const min = typeof schema.minLength === "number" ? schema.minLength : 0;
  return "x".repeat(Math.max(min, 1));
};

export const sample = (input: JsonSchema, root: JsonSchema = input): unknown => {
  const schema = resolve(input, root);
  if ("default" in schema) return schema.default;
  if ("const" in schema) return schema.const;
  if (Array.isArray(schema.enum)) return schema.enum[0];
  const options = [schema.anyOf, schema.oneOf].find(Array.isArray);
  if (Array.isArray(options)) {
    const first = options
      .map(asSchema)
      .find((option) => option !== undefined && option.type !== "null");
    return first === undefined ? null : sample(first, root);
  }
  switch (schema.type) {
    case "string":
      return sampleString(schema);
    case "integer":
    case "number":
      return typeof schema.minimum === "number" && schema.minimum > -1e15 ? schema.minimum : 0;
    case "boolean":
      return false;
    case "null":
      return null;
    case "array": {
      const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : [];
      const items = prefix.map((item) => sample(asSchema(item) ?? {}, root));
      const min = typeof schema.minItems === "number" ? schema.minItems : 0;
      const item = asSchema(schema.items);
      while (items.length < min && item !== undefined) items.push(sample(item, root));
      return items;
    }
    case "object": {
      const properties = asSchema(schema.properties) ?? {};
      const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
      return Object.fromEntries(
        Object.entries(properties)
          .filter(([key]) => required.has(key))
          .map(([key, value]) => [key, sample(asSchema(value) ?? {}, root)]),
      );
    }
    default:
      return null;
  }
};
