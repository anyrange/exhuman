import { useAtomSet } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import { Download } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { errorMessage } from "~/rpc/errors";
import { readFile } from "~/rpc/files";
import { exhRuntime } from "~/state/runtime";

const downloadAtom = exhRuntime.fn(readFile, { concurrent: true });

const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** A file the daemon wrote on its machine, with a way to get it here. */
export function SavedFile({
  path,
  bytes,
  detail,
  children,
}: {
  readonly path: string;
  readonly bytes: number;
  readonly detail?: string | undefined;
  readonly children?: ReactNode;
}) {
  const download = useAtomSet(downloadAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | undefined>(undefined);

  const save = async () => {
    setBusy(true);
    setFailed(undefined);
    const exit = await download(path);
    setBusy(false);
    if (Exit.isFailure(exit)) {
      const error = Cause.squash(exit.cause);
      setFailed(
        `The file could not be read${error instanceof Error ? `: ${errorMessage(error)}` : "."}`,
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
      data-saved-file
      className="flex flex-col gap-2.5 rounded-md border bg-background p-3 text-xs"
    >
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <code className="font-mono text-2xs break-all">{path}</code>
          <span className="text-2xs text-muted-foreground">
            {formatBytes(bytes)}
            {detail === undefined ? "" : `, ${detail}`}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void save()}
          disabled={busy}
        >
          {busy ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
          Download
        </Button>
      </div>
      {failed === undefined ? null : (
        <p role="alert" className="text-2xs text-destructive">
          {failed}
        </p>
      )}
      {children}
    </div>
  );
}
