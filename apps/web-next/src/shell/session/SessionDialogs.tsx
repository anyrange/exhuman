import { useAtomValue } from "@effect/atom-react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { Preset } from "@exhuman/contracts";
import * as Exit from "effect/Exit";
import { AsyncResult } from "effect/reactivity";
import { useId, useState, type ReactNode } from "react";
import { ErrorCallout } from "~/components/common/ErrorCallout";
import { SavedFile } from "~/components/common/SavedFile";
import { OptionGrid } from "~/components/inspector/OptionGrid";
import { Segments } from "~/components/inspector/Segments";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { failureOf, useCommand, useQuery } from "~/hooks/useCommand";
import { describeError, errorMessage, type ClientError } from "~/rpc/errors";
import { daemonStatusAtom } from "~/state/daemon";
import type { SessionDialog } from "~/state/ui";
import { freeName, nameProblem, presetOf, projectPath, STARTS } from "./sessions";

interface DialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onClosed: () => void;
}

const changes =
  ({ onClose }: DialogProps) =>
  (open: boolean) => {
    if (!open) onClose();
  };

const closed =
  ({ onClosed }: DialogProps) =>
  (open: boolean) => {
    if (!open) onClosed();
  };

function Failure({ error }: { readonly error: ClientError | undefined }) {
  return error === undefined ? null : (
    <ErrorCallout error={describeError(error)} message={errorMessage(error)} />
  );
}

function useRows() {
  const result = useQuery("session.list", {});
  return AsyncResult.isSuccess(result) ? result.value.output.sessions : [];
}

type Source = "preset" | "project";

function OpenDialog({ name: initial, ...dialog }: DialogProps & { readonly name?: string }) {
  const id = useId();
  const navigate = useNavigate();
  const { invoke, pending } = useCommand("session.open");
  const taken = useRows().map((row) => row.name);
  const [typed, setTyped] = useState(initial ?? "");
  const [source, setSource] = useState<Source>("preset");
  const [preset, setPreset] = useState<Preset>("asian");
  const [path, setPath] = useState("");
  const [error, setError] = useState<ClientError | undefined>(undefined);
  const suggested = freeName(taken);
  const name = typed.trim() === "" ? suggested : typed.trim();
  // The list refreshes with the new session while this dialog is still closing.
  const problem = pending || !dialog.open ? undefined : nameProblem(name, taken);
  const file = path.trim();
  const ready = problem === undefined && (source === "preset" || file !== "");

  const submit = async () => {
    setError(undefined);
    const exit = await invoke(
      "session.open",
      source === "preset" ? { name, preset } : { name, path: file },
      { quiet: true },
    );
    setError(failureOf(exit));
    if (Exit.isSuccess(exit)) {
      dialog.onClose();
      void navigate({ to: "/s/$session/body", params: { session: exit.value.output.name } });
    }
  };

  return (
    <Dialog open={dialog.open} onOpenChange={changes(dialog)} onOpenChangeComplete={closed(dialog)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New session</DialogTitle>
          <DialogDescription>
            A session is one live character. Agents and the exh command can edit it too.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !pending) void submit();
          }}
        >
          <FieldGroup>
            <Field data-invalid={problem !== undefined}>
              <FieldLabel htmlFor={`${id}-name`}>Session name</FieldLabel>
              <Input
                id={`${id}-name`}
                value={typed}
                placeholder={suggested}
                disabled={pending}
                spellCheck={false}
                aria-invalid={problem !== undefined}
                onChange={(event) => setTyped(event.target.value)}
              />
              {problem === undefined ? null : <FieldError>{problem}</FieldError>}
            </Field>
            <Field>
              <FieldTitle>Start from</FieldTitle>
              <Segments<Source>
                label="Start from"
                fill
                disabled={pending}
                segments={[
                  { id: "preset", label: "Preset" },
                  { id: "project", label: "Project file" },
                ]}
                value={source}
                onSelect={setSource}
              />
              {source === "preset" ? (
                <OptionGrid<Preset>
                  label="Preset"
                  columns={2}
                  align="start"
                  disabled={pending}
                  options={STARTS.map((start) => ({
                    id: start.id,
                    label: start.name,
                    detail: start.detail,
                  }))}
                  value={preset}
                  onSelect={setPreset}
                />
              ) : (
                <>
                  <Input
                    aria-label="Project file"
                    value={path}
                    placeholder="/path/to/project.exhuman"
                    disabled={pending}
                    spellCheck={false}
                    className="font-mono"
                    onChange={(event) => setPath(event.target.value)}
                  />
                  <FieldDescription>The full path on the daemon's machine.</FieldDescription>
                </>
              )}
            </Field>
          </FieldGroup>
          <Failure error={error} />
          <DialogFooter>
            <Button type="submit" disabled={!ready || pending}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending ? "Opening" : "Open session"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SaveDialog({ session, ...dialog }: DialogProps & { readonly session: string }) {
  const id = useId();
  const { invoke, pending } = useCommand("session.save");
  const status = useAtomValue(daemonStatusAtom);
  const home = AsyncResult.isSuccess(status) ? status.value.home : undefined;
  const row = useRows().find((entry) => entry.name === session);
  const suggested = projectPath(session, row?.savedPath, home);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [error, setError] = useState<ClientError | undefined>(undefined);
  const [saved, setSaved] = useState<{ readonly path: string; readonly bytes: number } | undefined>(
    undefined,
  );
  const path = (typed ?? suggested).trim();

  const submit = async () => {
    setError(undefined);
    setSaved(undefined);
    const exit = await invoke("session.save", { path }, { session, quiet: true });
    setError(failureOf(exit));
    if (Exit.isSuccess(exit)) setSaved(exit.value.output);
  };

  return (
    <Dialog open={dialog.open} onOpenChange={changes(dialog)} onOpenChangeComplete={closed(dialog)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save {session} as a project</DialogTitle>
          <DialogDescription>
            A project file keeps everything editable. Open it later as a new session.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (path !== "" && !pending) void submit();
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-path`}>Save to</FieldLabel>
            <Input
              id={`${id}-path`}
              value={typed ?? suggested}
              disabled={pending}
              spellCheck={false}
              className="font-mono"
              onChange={(event) => setTyped(event.target.value)}
            />
            <FieldDescription>
              The full path on the daemon's machine. A file that is already there is replaced.
            </FieldDescription>
          </Field>
          <Failure error={error} />
          {saved === undefined ? null : <SavedFile path={saved.path} bytes={saved.bytes} />}
          <DialogFooter>
            <Button type="submit" disabled={path === "" || pending}>
              {pending ? <Spinner data-icon="inline-start" /> : null}
              {pending ? "Saving" : "Save project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({
  title,
  description,
  action,
  pending,
  error,
  onConfirm,
  children,
  ...dialog
}: DialogProps & {
  readonly title: string;
  readonly description: string;
  readonly action: string;
  readonly pending: boolean;
  readonly error: ClientError | undefined;
  readonly onConfirm: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <AlertDialog
      open={dialog.open}
      onOpenChange={changes(dialog)}
      onOpenChangeComplete={closed(dialog)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <Failure error={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ResetDialog({
  session,
  preset: initial,
  ...dialog
}: DialogProps & { readonly session: string; readonly preset: string }) {
  const { invoke, pending } = useCommand("session.reset");
  const [preset, setPreset] = useState(() => presetOf(initial));
  const [error, setError] = useState<ClientError | undefined>(undefined);

  const reset = async () => {
    const exit = await invoke("session.reset", { preset }, { session, quiet: true });
    setError(failureOf(exit));
    if (Exit.isSuccess(exit)) dialog.onClose();
  };

  return (
    <ConfirmDialog
      {...dialog}
      title={`Reset ${session}?`}
      description="The body, face, hair, clothing, pose and lighting all go back to a fresh preset. You can undo it."
      action="Reset"
      pending={pending}
      error={error}
      onConfirm={() => void reset()}
    >
      <OptionGrid<Preset>
        label="Preset to start again from"
        columns={2}
        align="start"
        disabled={pending}
        options={STARTS.map((start) => ({
          id: start.id,
          label: start.name,
          detail: start.detail,
        }))}
        value={preset}
        onSelect={setPreset}
      />
    </ConfirmDialog>
  );
}

function DeleteDialog({ session, ...dialog }: DialogProps & { readonly session: string }) {
  const navigate = useNavigate();
  const { session: shown } = useParams({ strict: false });
  const { invoke, pending } = useCommand("session.delete");
  const [error, setError] = useState<ClientError | undefined>(undefined);

  const remove = async () => {
    const exit = await invoke("session.close", { name: session, forget: true }, { quiet: true });
    setError(failureOf(exit));
    if (Exit.isSuccess(exit)) {
      dialog.onClose();
      if (shown === session) void navigate({ to: "/" });
    }
  };

  return (
    <ConfirmDialog
      {...dialog}
      title={`Delete ${session}?`}
      description="The character goes away with its history and snapshots. Project files and exports stay. This cannot be undone."
      action="Delete"
      pending={pending}
      error={error}
      onConfirm={() => void remove()}
    />
  );
}

export function SessionDialogs({
  dialog,
  ...props
}: DialogProps & { readonly dialog: SessionDialog }) {
  switch (dialog._tag) {
    case "Open":
      return (
        <OpenDialog {...props} {...(dialog.name === undefined ? {} : { name: dialog.name })} />
      );
    case "Save":
      return <SaveDialog {...props} session={dialog.session} />;
    case "Reset":
      return <ResetDialog {...props} session={dialog.session} preset={dialog.preset} />;
    case "Delete":
      return <DeleteDialog {...props} session={dialog.session} />;
  }
}
