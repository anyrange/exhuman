import { useAtom, useAtomSet } from "@effect/atom-react";
import { findCommand } from "@exhuman/contracts";
import * as Exit from "effect/Exit";
import * as Predicate from "effect/Predicate";
import { Download } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";
import { CommandRunner } from "~/forms/CommandRunner";
import { readFile } from "~/rpc/files";
import { exhRuntime } from "~/state/runtime";
import { exportOpenAtom } from "~/state/ui";

const downloadAtom = exhRuntime.fn(readFile, { concurrent: true });

const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function ExportResult({ output }: { readonly output: unknown }) {
  const download = useAtomSet(downloadAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  if (!Predicate.isObject(output) || !("path" in output) || typeof output.path !== "string")
    return null;
  const path = output.path;
  const bytes = "bytes" in output && typeof output.bytes === "number" ? output.bytes : undefined;
  const notices =
    "notices" in output && Array.isArray(output.notices)
      ? output.notices.filter(Predicate.isString)
      : [];
  const save = async () => {
    setBusy(true);
    const exit = await download(path);
    setBusy(false);
    if (Exit.isFailure(exit)) {
      setFailed("The daemon could not read the exported file.");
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
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate font-mono text-2xs" title={path}>
          {path}
        </code>
        {bytes !== undefined ? (
          <span className="font-mono text-2xs text-muted-foreground">{formatBytes(bytes)}</span>
        ) : null}
        <Button size="sm" onClick={() => void save()} disabled={busy}>
          {busy ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
          Download
        </Button>
      </div>
      {failed !== undefined ? <p className="text-2xs text-destructive">{failed}</p> : null}
      {notices.map((notice) => (
        <p key={notice} className="text-2xs leading-snug text-muted-foreground">
          {notice}
        </p>
      ))}
    </div>
  );
}

export function ExportDialog({ session }: { readonly session: string }) {
  const [open, setOpen] = useAtom(exportOpenAtom);
  const command = findCommand("export");
  if (command === undefined) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export {session}</DialogTitle>
          <DialogDescription>
            The daemon writes the file on its machine. Download it here when it is done.
          </DialogDescription>
        </DialogHeader>
        <CommandRunner
          command={command}
          session={session}
          site="export"
          initialInput={{ format: "glb" }}
          submitLabel="Export"
          compact
          renderResult={(output) => <ExportResult output={output} />}
        />
      </DialogContent>
    </Dialog>
  );
}
