export interface LiveHandlers<A> {
  readonly send: (value: A, gesture: string) => Promise<number>;
  readonly settled: (revision: number) => void;
}

export interface LiveValue<A> {
  readonly change: (value: A) => void;
  readonly commit: (value: A) => void;
  readonly bind: (handlers: LiveHandlers<A>) => void;
}

let gestures = 0;
const nextGesture = () => {
  gestures += 1;
  return `g${Date.now().toString(36)}${gestures}`;
};

const sameValue = (a: unknown, b: unknown) =>
  Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.join() === b.join());

export const makeLiveValue = <A>(initial: LiveHandlers<A>): LiveValue<A> => {
  let handlers = initial;
  let gesture: string | undefined;
  let inflight = false;
  let committed = false;
  let queued: { readonly value: A } | undefined;
  let sent: { readonly value: A } | undefined;
  let revision = 0;

  const finish = () => {
    gesture = undefined;
    committed = false;
    sent = undefined;
    const landed = revision;
    revision = 0;
    handlers.settled(landed);
  };
  const pump = async (): Promise<void> => {
    if (inflight || gesture === undefined) return;
    const next = queued;
    queued = undefined;
    if (next === undefined || (sent !== undefined && sameValue(next.value, sent.value))) {
      if (committed) finish();
      return;
    }
    inflight = true;
    sent = next;
    revision = Math.max(revision, await handlers.send(next.value, gesture));
    inflight = false;
    return pump();
  };
  const push = (value: A, final: boolean) => {
    gesture ??= nextGesture();
    committed = final;
    queued = { value };
    void pump();
  };
  return {
    change: (value) => push(value, false),
    commit: (value) => push(value, true),
    bind: (next) => {
      handlers = next;
    },
  };
};
