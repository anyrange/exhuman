import { SessionName, SessionNotFound } from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { withClient } from "~/rpc/ExhClient";
import { connectionAtom, revisionAtom, sessionsSeqAtom, snapshotsSeqAtom } from "./events";
import { exhRuntime } from "./runtime";

export const daemonStatusAtom = exhRuntime.atom((get) => {
  get(connectionAtom);
  get(sessionsSeqAtom);
  return withClient((client) => client["Daemon.Status"]());
});

export const setupStatusAtom = exhRuntime.atom((get) => {
  get(connectionAtom);
  return withClient((client) => client["Setup.Status"]());
});

export const sessionInfoAtom = Atom.family((session: string) =>
  exhRuntime.atom((get) => {
    get(revisionAtom(session));
    get(snapshotsSeqAtom(session));
    get(sessionsSeqAtom);
    return Schema.decodeUnknownEffect(SessionName)(session).pipe(
      Effect.mapError(
        () =>
          new SessionNotFound({
            session,
            reason: "notFound",
            hint: "Session names use letters, digits, dot, dash and underscore.",
          }),
      ),
      Effect.flatMap((name) => withClient((client) => client["Session.Get"]({ session: name }))),
    );
  }),
);

export const daemonHealthAtom = exhRuntime.atom(
  withClient((client) => client["Daemon.Health"]()).pipe(Effect.map((health) => health.ok)),
);
