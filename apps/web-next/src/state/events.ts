import * as Effect from "effect/Effect";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import { withClient } from "~/rpc/ExhClient";
import { emptyLog, reduceEvent, sessionTrack } from "./eventLog";
import { CLIENT_LABEL, exhRuntime } from "./runtime";

export const eventLogResultAtom = Atom.keepAlive(
  exhRuntime.atom(
    Stream.unwrap(withClient((client) => Effect.succeed(client["Events.Subscribe"]({})))).pipe(
      Stream.retry(Schedule.spaced("1 second")),
      Stream.scan(() => emptyLog(CLIENT_LABEL), reduceEvent),
    ),
  ),
);

export const eventLogAtom = Atom.make((get) =>
  AsyncResult.getOrElse(get(eventLogResultAtom), () => emptyLog(CLIENT_LABEL)),
);

// Counts reconnects, not the first connection, so a read that started before the greeting is not
// thrown away by it.
export const reconnectsAtom = Atom.make((get) => Math.max(0, get(eventLogAtom).connections - 1));

export type Connection = "connecting" | "connected" | "offline";

export const connectionAtom = Atom.make((get): Connection => {
  const result = get(eventLogResultAtom);
  if (AsyncResult.isFailure(result)) return "offline";
  if (AsyncResult.isSuccess(result) && result.value.connectedAt !== undefined) return "connected";
  return "connecting";
});

export const sessionTrackAtom = Atom.family((session: string) =>
  Atom.make((get) => sessionTrack(get(eventLogAtom), session)),
);

export const revisionAtom = Atom.family((session: string) =>
  Atom.make((get) => get(sessionTrackAtom(session)).revision),
);

export const snapshotsSeqAtom = Atom.family((session: string) =>
  Atom.make((get) => get(sessionTrackAtom(session)).snapshotsSeq),
);

export const sessionsSeqAtom = Atom.make((get) => get(eventLogAtom).sessionsSeq);

export const lastOutsideChangeAtom = Atom.family((session: string) =>
  Atom.make((get) => get(sessionTrackAtom(session)).lastOutsideChange),
);

export const outsideBySectionAtom = Atom.family((session: string) =>
  Atom.make((get) => get(sessionTrackAtom(session)).outsideBySection),
);
