import { inputIssues, type AnyCommand } from "@exhuman/contracts";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { FieldSpec, ScalarKind } from "./fields";

export type RawValue = string | boolean | undefined;
export type RawValues = Readonly<Record<string, RawValue>>;

export interface FormIssue {
  readonly key: string | null;
  readonly message: string;
}

type Parsed =
  | { readonly _tag: "Omit" }
  | { readonly _tag: "Value"; readonly value: unknown }
  | { readonly _tag: "Invalid"; readonly message: string };

const omit: Parsed = { _tag: "Omit" };
const value = (input: unknown): Parsed => ({ _tag: "Value", value: input });
const invalid = (message: string): Parsed => ({ _tag: "Invalid", message });

const parseJson = (text: string): Parsed => {
  try {
    return value(JSON.parse(text));
  } catch {
    return invalid("Not valid JSON");
  }
};

const parseNumber = (text: string, integer: boolean): Parsed => {
  const number = Number(text);
  if (text === "" || !Number.isFinite(number)) return invalid("Enter a number");
  if (integer && !Number.isInteger(number)) return invalid("Enter a whole number");
  return value(number);
};

const parseScalar = (text: string, kind: ScalarKind | "mixed"): Parsed => {
  switch (kind) {
    case "number":
    case "integer":
      return parseNumber(text, kind === "integer");
    case "boolean":
      return text === "true"
        ? value(true)
        : text === "false"
          ? value(false)
          : invalid("Use true or false");
    case "mixed":
      if (text === "true" || text === "false") return value(text === "true");
      return Number.isFinite(Number(text)) && text !== "" ? value(Number(text)) : value(text);
    default:
      return value(text);
  }
};

const splitList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

const collect = (parts: ReadonlyArray<Parsed>): Parsed => {
  const values: Array<unknown> = [];
  for (const part of parts) {
    if (part._tag === "Invalid") return part;
    if (part._tag === "Value") values.push(part.value);
  }
  return value(values);
};

export const parseAssignments = (text: string, kind: ScalarKind | "mixed"): Parsed => {
  if (text.startsWith("{")) return parseJson(text);
  const entries: Array<[string, unknown]> = [];
  for (const part of text.split(/[\s,;]+/).filter((entry) => entry.length > 0)) {
    const at = part.indexOf("=");
    if (at <= 0) return invalid(`"${part}" is not key=value`);
    const parsed = parseScalar(part.slice(at + 1), kind);
    if (parsed._tag === "Invalid") return invalid(`${part.slice(0, at)}: ${parsed.message}`);
    if (parsed._tag === "Value") entries.push([part.slice(0, at), parsed.value]);
  }
  return value(Object.fromEntries(entries));
};

export const parseField = (field: FieldSpec, raw: RawValue): Parsed => {
  if (raw === undefined) return omit;
  if (typeof raw === "boolean") return field.kind === "boolean" ? value(raw) : omit;
  const text = field.kind === "json" || field.kind === "string" ? raw : raw.trim();
  if (text === "" && field.kind !== "string") return omit;
  if (text === "" && !field.required) return omit;
  switch (field.kind) {
    case "number":
    case "integer":
      return parseNumber(text, field.kind === "integer");
    case "boolean":
      return parseScalar(text, "boolean");
    case "enum":
    case "string":
    case "color":
      return value(text);
    case "list":
      return text.startsWith("[")
        ? parseJson(text)
        : collect(splitList(text).map((part) => parseScalar(part, field.item)));
    case "tuple":
      return text.startsWith("[")
        ? parseJson(text)
        : collect(
            splitList(text).map((part, index) => parseScalar(part, field.items[index] ?? "string")),
          );
    case "assignments":
      return parseAssignments(text, field.value);
    case "json":
      return parseJson(text);
  }
};

export const toInput = (fields: ReadonlyArray<FieldSpec>, raw: RawValues) => {
  const input: Record<string, unknown> = {};
  const issues: Array<FormIssue> = [];
  for (const field of fields) {
    const parsed = parseField(field, raw[field.key]);
    if (parsed._tag === "Invalid") issues.push({ key: field.key, message: parsed.message });
    if (parsed._tag === "Value") input[field.key] = parsed.value;
  }
  return { input, issues };
};

export const validateInput = (command: AnyCommand, input: unknown): ReadonlyArray<FormIssue> => {
  const result = Schema.decodeUnknownResult(command.input)(input, { errors: "all" });
  if (Result.isSuccess(result)) return [];
  return inputIssues(result.failure.issue).map((issue) => {
    const [head] = issue.path.split(".");
    return { key: head === undefined || head === "(input)" ? null : head, message: issue.message };
  });
};

export interface FormCheck {
  readonly input: Record<string, unknown>;
  readonly issues: ReadonlyArray<FormIssue>;
}

export const checkForm = (
  command: AnyCommand,
  fields: ReadonlyArray<FieldSpec>,
  raw: RawValues,
): FormCheck => {
  const parsed = toInput(fields, raw);
  if (parsed.issues.length > 0) return parsed;
  return { input: parsed.input, issues: validateInput(command, parsed.input) };
};

const formatScalar = (input: unknown) =>
  Predicate.isString(input) || typeof input === "number" || typeof input === "boolean"
    ? String(input)
    : JSON.stringify(input);

export const rawFromInput = (
  fields: ReadonlyArray<FieldSpec>,
  input: Readonly<Record<string, unknown>>,
): Record<string, RawValue> => {
  const raw: Record<string, RawValue> = {};
  for (const field of fields) {
    const current = input[field.key];
    if (current === undefined) continue;
    if (field.kind === "boolean" && typeof current === "boolean") raw[field.key] = current;
    else if (
      field.kind === "assignments" &&
      Predicate.isObject(current) &&
      !Array.isArray(current)
    ) {
      raw[field.key] = Object.entries(current)
        .map(([key, entry]) => `${key}=${formatScalar(entry)}`)
        .join(" ");
    } else if ((field.kind === "list" || field.kind === "tuple") && Array.isArray(current)) {
      raw[field.key] = current.map(formatScalar).join(", ");
    } else if (field.kind === "json") raw[field.key] = JSON.stringify(current);
    else raw[field.key] = formatScalar(current);
  }
  return raw;
};

const quote = (text: string) =>
  /^[\w.,:=/@+-][\w.,:#=/@+-]*$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

export const cliLine = (
  command: AnyCommand,
  input: Readonly<Record<string, unknown>>,
  session: string | undefined,
) => {
  const parts = ["exh"];
  if (session !== undefined && command.scope === "session") parts.push("--session", session);
  parts.push(command.name);
  for (const [key, entry] of Object.entries(input)) {
    if (key === command.assignments && Predicate.isObject(entry) && !Array.isArray(entry)) {
      for (const [name, assigned] of Object.entries(entry))
        parts.push(quote(`${name}=${formatScalar(assigned)}`));
      continue;
    }
    const flag = `--${key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`;
    const text =
      Array.isArray(entry) && entry.every((item) => !Predicate.isObject(item))
        ? entry.map(formatScalar).join(",")
        : formatScalar(entry);
    parts.push(flag, quote(text));
  }
  return parts.join(" ");
};
