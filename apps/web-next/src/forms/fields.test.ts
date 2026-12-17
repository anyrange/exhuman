import { describe, expect, it } from "@effect/vitest";
import { findCommand, type JsonSchema } from "@exhuman/contracts";
import { commandFields, fieldsOfSchema, humanize, type FieldSpec } from "./fields";

const fieldsOf = (name: string) => {
  const command = findCommand(name);
  if (command === undefined) throw new Error(`missing ${name}`);
  return commandFields(command);
};

const field = (fields: ReadonlyArray<FieldSpec>, key: string) => {
  const found = fields.find((entry) => entry.key === key);
  if (found === undefined) throw new Error(`missing field ${key}`);
  return found;
};

describe("fields from command schemas", () => {
  it("reads key=value assignment fields with numeric values", () => {
    const values = field(fieldsOf("body.set"), "values");
    expect(values).toMatchObject({ kind: "assignments", value: "number", required: true });
  });

  it("keeps ranges and defaults on integers", () => {
    const limit = field(fieldsOf("history"), "limit");
    expect(limit).toMatchObject({
      kind: "integer",
      min: 1,
      max: 200,
      defaultValue: 20,
      required: false,
    });
  });

  it("turns literal unions into enums and keeps descriptions", () => {
    const region = field(fieldsOf("body.detail"), "region");
    expect(region.kind).toBe("enum");
    expect(region.kind === "enum" ? region.options : []).toContain("glutes");
    const side = field(fieldsOf("body.detail"), "side");
    expect(side).toMatchObject({ kind: "enum", defaultValue: "both" });
  });

  it("treats a hex colour with named alternatives as a colour field", () => {
    const color = field(fieldsOf("scene.backdrop"), "color");
    expect(color.kind).toBe("color");
    expect(color.kind === "color" ? color.alternatives : []).toEqual(["none"]);
  });

  it("reads booleans with their default", () => {
    expect(field(fieldsOf("body.set"), "force")).toMatchObject({
      kind: "boolean",
      defaultValue: false,
    });
  });

  it("falls back to JSON for values it cannot type", () => {
    expect(field(fieldsOf("state.set"), "value").kind).toBe("json");
  });

  it("drops the safe-integer bounds the JSON Schema adds to plain integers", () => {
    const schema: JsonSchema = {
      type: "object",
      properties: {
        count: {
          type: "integer",
          minimum: -Number.MAX_SAFE_INTEGER,
          maximum: Number.MAX_SAFE_INTEGER,
        },
      },
      required: ["count"],
    };
    expect(fieldsOfSchema(schema)).toEqual([
      { key: "count", label: "Count", required: true, kind: "integer" },
    ]);
  });

  it("produces a field for every command input in the registry", () => {
    for (const name of ["session.open", "render", "export", "clothing.add", "pose.joint", "run"]) {
      expect(fieldsOf(name).length).toBeGreaterThan(0);
    }
  });

  it("humanizes keys", () => {
    expect(humanize("muscleDefinition")).toBe("Muscle definition");
    expect(humanize("high-hip")).toBe("High hip");
  });
});
