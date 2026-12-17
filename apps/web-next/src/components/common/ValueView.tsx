import * as Predicate from "effect/Predicate";
import { cn } from "~/lib/utils";

export const formatValue = (value: unknown): string => {
  if (value === null) return "null";
  if (value === undefined) return "—";
  if (typeof value === "number")
    return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  return JSON.stringify(value);
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isObject(value) && !Array.isArray(value);

const scalarList = (value: unknown): ReadonlyArray<unknown> | undefined =>
  Array.isArray(value) && value.length <= 8 && value.every((item) => !Predicate.isObject(item))
    ? value
    : undefined;

function Row({
  name,
  value,
  depth,
}: {
  readonly name: string;
  readonly value: unknown;
  readonly depth: number;
}) {
  if (isRecord(value) && Object.keys(value).length > 0 && depth < 4) {
    return (
      <div className="flex flex-col">
        <div className="pt-1.5 text-2xs font-medium text-muted-foreground">{name}</div>
        <div className="flex flex-col border-l pl-2.5">
          {Object.entries(value).map(([key, entry]) => (
            <Row key={key} name={key} value={entry} depth={depth + 1} />
          ))}
        </div>
      </div>
    );
  }
  const scalars = scalarList(value);
  if (Array.isArray(value) && scalars === undefined && depth < 4) {
    const list: ReadonlyArray<unknown> = value;
    return (
      <div className="flex flex-col">
        <div className="pt-1.5 text-2xs font-medium text-muted-foreground">
          {name} <span className="font-normal">({list.length})</span>
        </div>
        <div className="flex flex-col border-l pl-2.5">
          {Object.entries(list.slice(0, 40)).map(([position, entry]) => (
            <Row key={position} name={position} value={entry} depth={depth + 1} />
          ))}
        </div>
      </div>
    );
  }
  const text = scalars !== undefined ? scalars.map(formatValue).join(", ") : formatValue(value);
  const color = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  return (
    <div className="flex min-h-6 items-baseline justify-between gap-3 border-b border-border/50 py-0.5 last:border-b-0">
      <span className="shrink-0 text-muted-foreground">{name}</span>
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-right font-mono text-2xs",
          typeof value === "boolean" && "text-fitted",
        )}
      >
        {color !== undefined ? (
          <span
            className="size-2.5 shrink-0 rounded-sm border"
            style={{ backgroundColor: color }}
          />
        ) : null}
        <span className="truncate" title={text}>
          {text}
        </span>
      </span>
    </div>
  );
}

export function ValueView({
  value,
  className,
}: {
  readonly value: unknown;
  readonly className?: string;
}) {
  if (!isRecord(value))
    return (
      <pre className={cn("font-mono text-2xs whitespace-pre-wrap", className)}>
        {formatValue(value)}
      </pre>
    );
  return (
    <div className={cn("flex flex-col text-xs", className)}>
      {Object.entries(value).map(([key, entry]) => (
        <Row key={key} name={key} value={entry} depth={0} />
      ))}
    </div>
  );
}
