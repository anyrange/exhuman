import { useId } from "react";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import type { FieldSpec } from "./fields";
import type { FormIssue, RawValue, RawValues } from "./values";

const NONE = "__unset__";

const placeholderOf = (field: FieldSpec) => {
  if (field.defaultValue !== undefined) {
    return typeof field.defaultValue === "object"
      ? JSON.stringify(field.defaultValue)
      : String(field.defaultValue);
  }
  switch (field.kind) {
    case "assignments":
      return "key=value key=value";
    case "list":
      return "a, b, c";
    case "tuple":
      return field.items.map((item) => item).join(", ");
    case "json":
      return "JSON";
    case "color":
      return "#rrggbb";
    default:
      return field.required ? "" : "optional";
  }
};

const rangeOf = (field: FieldSpec) => {
  if (
    field.kind !== "number" &&
    field.kind !== "integer" &&
    field.kind !== "assignments" &&
    field.kind !== "list"
  )
    return undefined;
  const { min, max } = field;
  if (min === undefined && max === undefined) return undefined;
  if (field.kind === "list") return `${min ?? 0}–${max ?? "∞"} items`;
  return `${min ?? "−∞"} – ${max ?? "∞"}`;
};

interface ControlProps {
  readonly field: FieldSpec;
  readonly id: string;
  readonly value: RawValue;
  readonly invalid: boolean;
  readonly onChange: (value: RawValue) => void;
}

function EnumControl({
  field,
  id,
  value,
  invalid,
  onChange,
}: ControlProps & { readonly field: Extract<FieldSpec, { kind: "enum" }> }) {
  const current = typeof value === "string" ? value : undefined;
  if (field.options.length <= 4 && field.options.every((option) => option.length <= 10)) {
    return (
      <ToggleGroup
        id={id}
        variant="outline"
        size="sm"
        spacing={0}
        aria-invalid={invalid}
        value={current === undefined ? [] : [current]}
        onValueChange={(next) => onChange(next[0])}
      >
        {field.options.map((option) => (
          <ToggleGroupItem key={option} value={option} className="font-mono text-2xs">
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }
  return (
    <Select
      value={current ?? NONE}
      onValueChange={(next) => onChange(next === NONE || next === null ? undefined : String(next))}
    >
      <SelectTrigger id={id} size="sm" className="w-full font-mono text-2xs" aria-invalid={invalid}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {field.required ? null : (
            <SelectItem value={NONE} className="text-muted-foreground">
              {field.defaultValue !== undefined
                ? `default (${String(field.defaultValue)})`
                : "not set"}
            </SelectItem>
          )}
          {field.options.map((option) => (
            <SelectItem key={option} value={option} className="font-mono text-2xs">
              {option}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function Control(props: ControlProps) {
  const { field, id, value, invalid, onChange } = props;
  const text = typeof value === "string" ? value : "";
  switch (field.kind) {
    case "boolean":
      return (
        <Switch
          id={id}
          size="sm"
          aria-invalid={invalid}
          checked={value === true || (value === undefined && field.defaultValue === true)}
          onCheckedChange={(checked) => onChange(checked)}
        />
      );
    case "enum":
      return <EnumControl {...props} field={field} />;
    case "assignments":
    case "json":
      return (
        <Textarea
          id={id}
          aria-invalid={invalid}
          value={text}
          rows={field.kind === "json" ? 3 : 2}
          placeholder={placeholderOf(field)}
          spellCheck={false}
          className="min-h-0 font-mono text-2xs"
          onChange={(event) => onChange(event.target.value === "" ? undefined : event.target.value)}
        />
      );
    case "color":
      return (
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            aria-label={`${field.label} swatch`}
            className="size-7 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
            value={/^#[0-9a-f]{6}$/i.test(text) ? text : "#808080"}
            onChange={(event) => onChange(event.target.value)}
          />
          <Input
            id={id}
            list={`${id}-alternatives`}
            aria-invalid={invalid}
            value={text}
            placeholder={placeholderOf(field)}
            className="h-7 font-mono text-2xs"
            onChange={(event) =>
              onChange(event.target.value === "" ? undefined : event.target.value)
            }
          />
          <datalist id={`${id}-alternatives`}>
            {field.alternatives.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        </div>
      );
    default:
      return (
        <>
          <Input
            id={id}
            list={
              field.kind === "string" && field.suggestions.length > 0
                ? `${id}-suggestions`
                : undefined
            }
            inputMode={
              field.kind === "number" ? "decimal" : field.kind === "integer" ? "numeric" : undefined
            }
            aria-invalid={invalid}
            value={text}
            placeholder={placeholderOf(field)}
            spellCheck={false}
            className={cn("h-7 text-xs", field.kind !== "string" && "font-mono text-2xs")}
            onChange={(event) =>
              onChange(event.target.value === "" ? undefined : event.target.value)
            }
          />
          {field.kind === "string" && field.suggestions.length > 0 ? (
            <datalist id={`${id}-suggestions`}>
              {field.suggestions.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          ) : null}
        </>
      );
  }
}

export interface SchemaFormProps {
  readonly fields: ReadonlyArray<FieldSpec>;
  readonly values: RawValues;
  readonly issues: ReadonlyArray<FormIssue>;
  readonly onChange: (key: string, value: RawValue) => void;
  readonly disabled?: boolean;
}

export function SchemaForm({
  fields,
  values,
  issues,
  onChange,
  disabled = false,
}: SchemaFormProps) {
  const formId = useId();
  if (fields.length === 0) {
    return <p className="text-xs text-muted-foreground">This command takes no input.</p>;
  }
  return (
    <FieldGroup className="gap-3" data-disabled={disabled || undefined}>
      {fields.map((field) => {
        const id = `${formId}-${field.key}`;
        const fieldIssues = issues.filter((issue) => issue.key === field.key);
        const invalid = fieldIssues.length > 0;
        const range = rangeOf(field);
        const inline = field.kind === "boolean";
        return (
          <Field
            key={field.key}
            data-invalid={invalid || undefined}
            orientation={inline ? "horizontal" : "vertical"}
            className="gap-1"
          >
            <FieldLabel htmlFor={id} className="flex w-full items-baseline gap-1.5 text-xs">
              <span>{field.label}</span>
              {field.label.toLowerCase().replaceAll(" ", "") !== field.key.toLowerCase() ? (
                <code className="font-mono text-2xs font-normal text-muted-foreground">
                  {field.key}
                </code>
              ) : null}
              {field.required ? (
                <span className="text-2xs font-normal text-tape-ink">required</span>
              ) : null}
              {range !== undefined ? (
                <span className="ml-auto font-mono text-2xs font-normal text-muted-foreground">
                  {range}
                </span>
              ) : null}
            </FieldLabel>
            <Control
              field={field}
              id={id}
              value={values[field.key]}
              invalid={invalid}
              onChange={(value) => onChange(field.key, value)}
            />
            {field.description !== undefined && !inline ? (
              <FieldDescription className="text-2xs leading-snug">
                {field.description}
              </FieldDescription>
            ) : null}
            {invalid ? (
              <FieldError className="text-2xs">
                {fieldIssues.map((issue) => issue.message).join(". ")}
              </FieldError>
            ) : null}
          </Field>
        );
      })}
    </FieldGroup>
  );
}
