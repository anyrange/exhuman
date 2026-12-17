import { describe, expect, it } from "@effect/vitest";
import { findCommand } from "@exhuman/contracts";
import { commandFields, type FieldSpec } from "./fields";
import { checkForm, cliLine, parseAssignments, parseField, rawFromInput } from "./values";

const command = (name: string) => {
  const found = findCommand(name);
  if (found === undefined) throw new Error(`missing ${name}`);
  return found;
};

const number: FieldSpec = { key: "n", label: "N", required: true, kind: "number" };
const integer: FieldSpec = { key: "i", label: "I", required: false, kind: "integer" };

describe("parsing raw form values", () => {
  it("parses numbers and rejects text", () => {
    expect(parseField(number, " 66.5 ")).toEqual({ _tag: "Value", value: 66.5 });
    expect(parseField(number, "abc")).toEqual({ _tag: "Invalid", message: "Enter a number" });
    expect(parseField(integer, "1.5")).toEqual({
      _tag: "Invalid",
      message: "Enter a whole number",
    });
    expect(parseField(integer, "")).toEqual({ _tag: "Omit" });
  });

  it("parses key=value pairs and JSON objects", () => {
    expect(parseAssignments("waist=66 height=172", "number")).toEqual({
      _tag: "Value",
      value: { waist: 66, height: 172 },
    });
    expect(parseAssignments('{"waist": 70}', "number")).toEqual({
      _tag: "Value",
      value: { waist: 70 },
    });
    expect(parseAssignments("waist", "number")._tag).toBe("Invalid");
    expect(parseAssignments("waist=wide", "number")).toEqual({
      _tag: "Invalid",
      message: "waist: Enter a number",
    });
  });

  it("guesses scalar types for mixed assignments", () => {
    expect(parseAssignments("visible=true size=2 name=tee", "mixed")).toEqual({
      _tag: "Value",
      value: { visible: true, size: 2, name: "tee" },
    });
  });
});

describe("checking a form against the command schema", () => {
  it("reports schema decoding messages on the field that failed", () => {
    const history = command("history");
    const { issues } = checkForm(history, commandFields(history), { limit: "500" });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.key).toBe("limit");
    expect(issues[0]?.message).toMatch(/200/);
  });

  it("reports a missing required field", () => {
    const set = command("body.set");
    const { issues } = checkForm(set, commandFields(set), {});
    expect(issues.map((issue) => issue.key)).toContain("values");
  });

  it("reports parse errors before decoding", () => {
    const set = command("body.set");
    const { issues } = checkForm(set, commandFields(set), { values: "waist=" });
    expect(issues).toEqual([{ key: "values", message: "waist: Enter a number" }]);
  });

  it("returns the input when the form is valid", () => {
    const set = command("body.set");
    const check = checkForm(set, commandFields(set), { values: "waist=70", force: true });
    expect(check).toEqual({ input: { values: { waist: 70 }, force: true }, issues: [] });
  });

  it("prefills raw values from an input and back", () => {
    const set = command("body.set");
    const fields = commandFields(set);
    const raw = rawFromInput(fields, { values: { waist: 70, hip: 90 }, pin: ["height"] });
    expect(raw).toEqual({ values: "waist=70 hip=90", pin: "height" });
    expect(checkForm(set, fields, raw).input).toEqual({
      values: { waist: 70, hip: 90 },
      pin: ["height"],
    });
  });
});

describe("cli line", () => {
  it("renders assignments bare and flags in kebab case", () => {
    expect(
      cliLine(command("body.set"), { values: { waist: 70 }, pin: ["height", "hip"] }, "hero"),
    ).toBe("exh --session hero body.set waist=70 --pin height,hip");
    expect(cliLine(command("session.list"), {}, "hero")).toBe("exh session.list");
    expect(cliLine(command("hair.color"), { color: "#7b4731" }, "hero")).toBe(
      "exh --session hero hair.color --color '#7b4731'",
    );
    expect(cliLine(command("snapshot.create"), { name: "before hair" }, "hero")).toBe(
      "exh --session hero snapshot.create --name 'before hair'",
    );
  });
});
