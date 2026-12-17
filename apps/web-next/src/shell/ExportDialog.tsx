import { useAtom, useAtomSet } from "@effect/atom-react";
import {
  ExportFormat,
  exportCommand,
  TEXTURE_RESOLUTIONS,
  type CommandInput,
  type CommandOutput,
} from "@exhuman/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { Download, PackageOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { labelOf, useCatalog } from "~/components/inspector/catalog";
import { CatalogNotice } from "~/components/inspector/CatalogNotice";
import { Hint } from "~/components/inspector/Feedback";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { NEVER, SectionScopeContext } from "~/components/inspector/scope";
import { Segments } from "~/components/inspector/Segments";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { cliLine } from "~/forms/values";
import { failureOf, useCommand, useQuery } from "~/hooks/useCommand";
import { describeError, errorMessage, type ClientError } from "~/rpc/errors";
import { readFile } from "~/rpc/files";
import { exhRuntime } from "~/state/runtime";
import { exportOpenAtom } from "~/state/ui";
import { exportInput, glbLine, hasRig, isTextured, saysUnavailable } from "./exportForm";

type ExportOutput = CommandOutput<"export">;

const downloadAtom = exhRuntime.fn(readFile, { concurrent: true });

const isFormat = Schema.is(ExportFormat);

const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function ExportResult({ output }: { readonly output: ExportOutput }) {
  const download = useAtomSet(downloadAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const summary = glbLine(output.glb);

  const save = async () => {
    setBusy(true);
    setFailed(undefined);
    const exit = await download(output.path);
    setBusy(false);
    if (Exit.isFailure(exit)) {
      const error = Cause.squash(exit.cause);
      setFailed(
        `The exported file could not be read${error instanceof Error ? `: ${errorMessage(error)}` : "."}`,
      );
      return;
    }
    const url = URL.createObjectURL(exit.value.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = exit.value.header.name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      role="status"
      data-export-result
      className="flex flex-col gap-2.5 rounded-md border bg-background p-3 text-xs"
    >
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <code className="font-mono text-2xs break-all">{output.path}</code>
          <span className="text-2xs text-muted-foreground">
            {formatBytes(output.bytes)}
            {summary !== undefined ? `, ${summary}` : ""}
          </span>
        </div>
        <Button size="sm" onClick={() => void save()} disabled={busy}>
          {busy ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
          Download
        </Button>
      </div>
      {failed !== undefined ? (
        <p role="alert" className="text-2xs text-destructive">
          {failed}
        </p>
      ) : null}
      {output.notices.length > 0 ? (
        <div className="flex flex-col gap-1 border-t pt-2 text-2xs leading-snug">
          <h3 className="font-medium">Licence notice. Keep it with the file.</h3>
          {output.notices.map((notice) => (
            <p key={notice} className="break-words text-muted-foreground">
              {notice}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ExportForm({
  session,
  pending,
  error,
  onExport,
}: {
  readonly session: string;
  readonly pending: boolean;
  readonly error: { readonly format: ExportFormat; readonly cause: ClientError } | undefined;
  readonly onExport: (input: CommandInput<"export">) => void;
}) {
  const formats = useCatalog("exports");
  const keys = useQuery("state.get", { keys: true }, session);
  const [format, setFormat] = useState<ExportFormat>("glb");
  const [resolution, setResolution] = useState(2048);
  const [out, setOut] = useState("");
  const rigless = AsyncResult.isSuccess(keys) && !hasRig(keys.value.output.value);
  const input = exportInput({ format, resolution, out });

  return (
    <form
      className="flex min-w-0 flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onExport(input);
      }}
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium">Format</span>
        <CatalogNotice catalog={formats} what="export formats" />
        <OptionGrid
          label="Export format"
          columns={2}
          align="start"
          value={format}
          disabled={pending}
          options={formats.rows
            .filter((entry) => isFormat(entry.id))
            .map((entry) => ({
              id: entry.id,
              label: labelOf(entry),
              disabled:
                (entry.id === "animation" && rigless) ||
                (error?.format === entry.id && saysUnavailable(error.cause)),
            }))}
          onSelect={(next) => {
            if (isFormat(next)) setFormat(next);
          }}
        />
        {rigless ? (
          <Hint>
            Animation export is off because this character has no animation rig. The rigged model
            (GLB) exports the current pose with its skeleton.
          </Hint>
        ) : null}
      </div>
      {isTextured(format) ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium">Texture size</span>
          <Segments
            label="Texture size"
            disabled={pending}
            value={String(resolution)}
            segments={TEXTURE_RESOLUTIONS.map((size) => ({
              id: String(size),
              label: String(size),
            }))}
            onSelect={(size) => setResolution(Number(size))}
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="export-out" className="text-xs font-medium">
          Save to <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input
          id="export-out"
          value={out}
          disabled={pending}
          spellCheck={false}
          placeholder="The session's exports folder"
          className="font-mono"
          onChange={(event) => setOut(event.target.value)}
        />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <code
          className="min-w-0 flex-1 truncate rounded-sm bg-muted px-1.5 py-1 font-mono text-2xs text-muted-foreground"
          title={cliLine(exportCommand, input, session)}
        >
          {cliLine(exportCommand, input, session)}
        </code>
        <Button type="submit" size="sm" disabled={pending || formats.rows.length === 0}>
          {pending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <PackageOpen data-icon="inline-start" />
          )}
          {pending ? "Exporting" : "Export"}
        </Button>
      </div>
      {error !== undefined ? (
        <ErrorCallout error={describeError(error.cause)} message={errorMessage(error.cause)} />
      ) : null}
    </form>
  );
}

// The run lives outside the dialog's content, so closing the dialog during a
// long export does not lose the file.
function SessionExport({ session }: { readonly session: string }) {
  const [open, setOpen] = useAtom(exportOpenAtom);
  const { invoke, pending } = useCommand("export");
  const scope = useMemo(() => ({ session, confirmed: NEVER }), [session]);
  const [output, setOutput] = useState<ExportOutput | undefined>(undefined);
  const [error, setError] = useState<
    { readonly format: ExportFormat; readonly cause: ClientError } | undefined
  >(undefined);

  const run = async (input: CommandInput<"export">) => {
    setOutput(undefined);
    setError(undefined);
    const exit = await invoke("export", input, { session, quiet: true });
    const cause = failureOf(exit);
    if (cause !== undefined) setError({ format: input.format, cause });
    if (Exit.isSuccess(exit)) setOutput(exit.value.output);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export {session}</DialogTitle>
          <DialogDescription>
            The daemon writes the file on its machine. Download it here when it is done.
          </DialogDescription>
        </DialogHeader>
        <SectionScopeContext value={scope}>
          <ExportForm
            session={session}
            pending={pending}
            error={error}
            onExport={(input) => void run(input)}
          />
        </SectionScopeContext>
        {output !== undefined ? <ExportResult key={output.path} output={output} /> : null}
      </DialogContent>
    </Dialog>
  );
}

export function ExportDialog({ session }: { readonly session: string }) {
  return <SessionExport key={session} session={session} />;
}
