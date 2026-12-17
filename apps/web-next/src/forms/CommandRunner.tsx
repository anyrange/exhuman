import type { AnyCommand, KnownCommandName } from "@exhuman/contracts";
import { Play } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { ValueView } from "~/components/common/ValueView";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { Spinner } from "~/components/ui/spinner";
import { failureOf, useCommand } from "~/hooks/useCommand";
import { describeError, errorMessage, type ErrorView } from "~/rpc/errors";
import { cn } from "~/lib/utils";
import { commandFields } from "./fields";
import { SchemaForm } from "./SchemaForm";
import {
  checkForm,
  cliLine,
  rawFromInput,
  type FormIssue,
  type RawValue,
  type RawValues,
} from "./values";
import * as Exit from "effect/Exit";

type Outcome =
  | { readonly _tag: "Idle" }
  | {
      readonly _tag: "Done";
      readonly output: unknown;
      readonly ms: number;
      readonly revision: number | undefined;
    }
  | { readonly _tag: "Failed"; readonly error: ErrorView; readonly message: string };

export interface CommandRunnerProps {
  readonly command: AnyCommand;
  readonly session: string | undefined;
  readonly site: string;
  readonly initialInput?: Readonly<Record<string, unknown>>;
  readonly submitLabel?: string;
  readonly compact?: boolean;
  readonly onDone?: (output: unknown) => void;
  readonly renderResult?: (output: unknown) => ReactNode;
}

export function CommandRunner({
  command,
  session,
  site,
  initialInput,
  submitLabel = "Run",
  compact = false,
  onDone,
  renderResult,
}: CommandRunnerProps) {
  const fields = useMemo(() => commandFields(command), [command]);
  const [values, setValues] = useState<RawValues>(() =>
    initialInput === undefined ? {} : rawFromInput(fields, initialInput),
  );
  const [issues, setIssues] = useState<ReadonlyArray<FormIssue>>([]);
  const [submitted, setSubmitted] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ _tag: "Idle" });
  const { invokeUnknown, pending } = useCommand(site);
  const check = useMemo(() => checkForm(command, fields, values), [command, fields, values]);

  const change = (key: string, value: RawValue) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const shownIssues = submitted ? check.issues : issues;
  const formIssues = shownIssues.filter(
    (issue) => issue.key === null || !fields.some((field) => field.key === issue.key),
  );

  const submit = async () => {
    setSubmitted(true);
    setIssues(check.issues);
    if (check.issues.length > 0) return;
    const started = performance.now();
    const exit = await invokeUnknown(command.name as KnownCommandName, check.input, {
      session,
      quiet: true,
    });
    const error = failureOf(exit);
    if (error !== undefined) {
      setOutcome({ _tag: "Failed", error: describeError(error), message: errorMessage(error) });
      return;
    }
    if (Exit.isSuccess(exit)) {
      setOutcome({
        _tag: "Done",
        output: exit.value.output,
        ms: Math.round(performance.now() - started),
        revision: exit.value.change?.revision,
      });
      onDone?.(exit.value.output);
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <SchemaForm
        fields={fields}
        values={values}
        issues={shownIssues}
        onChange={change}
        disabled={pending}
      />
      {formIssues.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-2xs text-destructive">
          {formIssues.map((issue) => (
            <li key={`${issue.key ?? ""}:${issue.message}`}>{issue.message}</li>
          ))}
        </ul>
      ) : null}
      <div className={cn("flex items-center gap-2", compact && "justify-between")}>
        <code
          className="min-w-0 flex-1 truncate rounded-sm bg-muted px-1.5 py-1 font-mono text-2xs text-muted-foreground"
          title={cliLine(command, check.input, session)}
        >
          {cliLine(command, check.input, session)}
        </code>
        {compact ? null : <Kbd className="shrink-0">⌘↵</Kbd>}
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
          {submitLabel}
        </Button>
      </div>
      {outcome._tag === "Failed" ? (
        <ErrorCallout error={outcome.error} message={outcome.message} />
      ) : null}
      {outcome._tag === "Done" ? (
        <div className="flex flex-col gap-1.5 rounded-md border bg-background/60 p-2" data-result>
          <div className="flex items-center gap-2 text-2xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-success" />
            <span>Done in {outcome.ms} ms</span>
            {outcome.revision !== undefined ? (
              <span className="font-mono">rev {outcome.revision}</span>
            ) : null}
          </div>
          {renderResult !== undefined ? (
            renderResult(outcome.output)
          ) : (
            <ValueView value={outcome.output} />
          )}
        </div>
      ) : null}
    </form>
  );
}
