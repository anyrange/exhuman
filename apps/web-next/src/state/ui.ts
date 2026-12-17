import type { KnownCommandName } from "@exhuman/contracts";
import { Atom } from "effect/reactivity";

export interface PaletteState {
  readonly open: boolean;
  readonly command: KnownCommandName | undefined;
}

export const paletteAtom = Atom.make<PaletteState>({ open: false, command: undefined }).pipe(
  Atom.keepAlive,
);

export type DockTab = "activity" | "history" | "snapshots";

export interface DockState {
  readonly open: boolean;
  readonly tab: DockTab;
  readonly reads: boolean;
}

export const dockAtom = Atom.make<DockState>({
  open: true,
  tab: "activity",
  reads: false,
}).pipe(Atom.keepAlive);

export const exportOpenAtom = Atom.make(false).pipe(Atom.keepAlive);

export type SessionDialog =
  | { readonly _tag: "Open"; readonly name?: string | undefined }
  | { readonly _tag: "Save"; readonly session: string }
  | { readonly _tag: "Reset"; readonly session: string; readonly preset: string }
  | { readonly _tag: "Delete"; readonly session: string };

export const sessionDialogAtom = Atom.make<SessionDialog | undefined>(undefined).pipe(
  Atom.keepAlive,
);
