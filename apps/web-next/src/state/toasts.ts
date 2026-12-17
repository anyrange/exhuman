import { Atom } from "effect/reactivity";
import type { ErrorView } from "~/rpc/errors";

export interface Toast {
  readonly id: number;
  readonly command: string;
  readonly message: string;
  readonly error: ErrorView;
}

export const toastsAtom = Atom.make<ReadonlyArray<Toast>>([]).pipe(Atom.keepAlive);

let nextId = 0;

export const pushToast = (toasts: ReadonlyArray<Toast>, toast: Omit<Toast, "id">) => {
  nextId += 1;
  return [...toasts, { ...toast, id: nextId }].slice(-4);
};
