import { useLayoutEffect, useState } from "react";

export interface LiveEditState<A = number> {
  inflight: boolean;
  pending: A | undefined;
  lastSent: A | undefined;
  gesture: string | undefined;
  committed: boolean;
}

export interface LiveEdit<A = number> {
  readonly change: (value: A) => void;
  readonly commit: (value: A) => void;
  readonly bind: (handlers: LiveEditHandlers<A>) => void;
}

let gestureCounter = 0;

export interface LiveEditHandlers<A = number> {
  readonly send: (value: A, gesture: string) => Promise<void>;
  readonly settled: () => void;
}

export const makeLiveEdit = <A = number>(
  state: LiveEditState<NoInfer<A>>,
  initial: LiveEditHandlers<A>,
): LiveEdit<A> => {
  let handlers = initial;
  const finish = () => {
    state.gesture = undefined;
    state.committed = false;
    state.lastSent = undefined;
    handlers.settled();
  };
  const pump = async (): Promise<void> => {
    if (state.inflight || state.gesture === undefined) return;
    const value = state.pending;
    state.pending = undefined;
    if (value === undefined || value === state.lastSent) {
      if (state.committed) finish();
      return;
    }
    state.inflight = true;
    state.lastSent = value;
    await handlers.send(value, state.gesture);
    state.inflight = false;
    return pump();
  };
  const start = () => {
    if (state.gesture === undefined) {
      gestureCounter += 1;
      state.gesture = `g${Date.now().toString(36)}${gestureCounter}`;
    }
  };
  return {
    change: (value) => {
      start();
      state.committed = false;
      state.pending = value;
      void pump();
    },
    commit: (value) => {
      start();
      state.committed = true;
      state.pending = value;
      void pump();
    },
    bind: (next) => {
      handlers = next;
    },
  };
};

export function useLiveEdit<A = number>(
  send: (value: A, gesture: string) => Promise<void>,
  settled: () => void,
): LiveEdit<A> {
  const [edit] = useState(() =>
    makeLiveEdit<A>(
      {
        inflight: false,
        pending: undefined,
        lastSent: undefined,
        gesture: undefined,
        committed: false,
      },
      { send, settled },
    ),
  );
  useLayoutEffect(() => {
    edit.bind({ send, settled });
  });
  return edit;
}
