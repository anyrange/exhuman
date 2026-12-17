import { useLayoutEffect, useState } from "react";

export interface LiveEditState {
  inflight: boolean;
  pending: number | undefined;
  lastSent: number | undefined;
  gesture: string | undefined;
  committed: boolean;
}

export interface LiveEdit {
  readonly change: (value: number) => void;
  readonly commit: (value: number) => void;
  readonly bind: (handlers: LiveEditHandlers) => void;
}

let gestureCounter = 0;

export interface LiveEditHandlers {
  readonly send: (value: number, gesture: string) => Promise<void>;
  readonly settled: () => void;
}

export const makeLiveEdit = (state: LiveEditState, initial: LiveEditHandlers): LiveEdit => {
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

export function useLiveEdit(
  send: (value: number, gesture: string) => Promise<void>,
  settled: () => void,
): LiveEdit {
  const [edit] = useState(() =>
    makeLiveEdit(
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
