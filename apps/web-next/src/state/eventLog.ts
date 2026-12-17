import type { DaemonEvent, DiffEntry, ErrorBody } from "@exhuman/contracts";

export type Source = "you" | "web" | "cli" | "mcp" | "agent" | "daemon";

export const sourceOf = (client: string | null | undefined, self: string): Source => {
  if (client === undefined || client === null || client === "") return "daemon";
  if (client === self) return "you";
  if (client === "web" || client.startsWith("web.")) return "web";
  if (client === "cli" || client.startsWith("cli.")) return "cli";
  if (client === "mcp" || client.startsWith("mcp.")) return "mcp";
  return "agent";
};

export interface ActivityEntry {
  readonly seq: number;
  readonly at: string;
  readonly session: string | null;
  readonly command: string;
  readonly client: string | null;
  readonly source: Source;
  readonly readOnly: boolean;
  readonly ok: boolean;
  readonly ms: number;
  readonly input: unknown;
  readonly error: ErrorBody | undefined;
  readonly changed: ReadonlyArray<string>;
  readonly diff: ReadonlyArray<DiffEntry>;
  readonly revision: number | undefined;
  readonly repeats: number;
}

export interface StateChange {
  readonly seq: number;
  readonly at: string;
  readonly command: string;
  readonly client: string | null;
  readonly source: Source;
  readonly changed: ReadonlyArray<string>;
}

export interface SessionTrack {
  readonly revision: number;
  readonly stateHash: string | undefined;
  readonly live: boolean;
  readonly lastChange: StateChange | undefined;
  readonly lastOutsideChange: StateChange | undefined;
  readonly outsideBySection: Readonly<Partial<Record<SectionId, StateChange>>>;
  readonly snapshotsSeq: number;
}

export interface EventLog {
  readonly self: string;
  readonly seq: number;
  readonly connectedAt: string | undefined;
  readonly activity: ReadonlyArray<ActivityEntry>;
  readonly sessions: Readonly<Record<string, SessionTrack>>;
  readonly sessionsSeq: number;
}

export const ACTIVITY_LIMIT = 300;

export const emptyLog = (self: string): EventLog => ({
  self,
  seq: 0,
  connectedAt: undefined,
  activity: [],
  sessions: {},
  sessionsSeq: 0,
});

const emptyTrack: SessionTrack = {
  revision: 0,
  stateHash: undefined,
  live: true,
  lastChange: undefined,
  lastOutsideChange: undefined,
  outsideBySection: {},
  snapshotsSeq: 0,
};

const updateTrack = (
  log: EventLog,
  session: string,
  update: (track: SessionTrack) => SessionTrack,
): EventLog["sessions"] => ({
  ...log.sessions,
  [session]: update(log.sessions[session] ?? emptyTrack),
});

const sameCall = (entry: ActivityEntry, next: ActivityEntry) =>
  entry.command === next.command &&
  entry.client === next.client &&
  entry.session === next.session &&
  entry.readOnly &&
  next.readOnly &&
  entry.ok &&
  next.ok &&
  JSON.stringify(entry.input) === JSON.stringify(next.input);

const pushActivity = (activity: ReadonlyArray<ActivityEntry>, entry: ActivityEntry) => {
  const [head, ...rest] = activity;
  if (head !== undefined && sameCall(head, entry)) {
    return [{ ...entry, repeats: head.repeats + 1 }, ...rest];
  }
  return [entry, ...activity].slice(0, ACTIVITY_LIMIT);
};

const bySection = (
  current: SessionTrack["outsideBySection"],
  change: StateChange,
  own: boolean,
): SessionTrack["outsideBySection"] => {
  const next = { ...current };
  for (const path of change.changed) {
    const section = sectionForPath(path);
    if (section === undefined) continue;
    if (own) delete next[section];
    else next[section] = change;
  }
  return next;
};

export const reduceEvent = (log: EventLog, event: DaemonEvent): EventLog => {
  const seq = log.seq + 1;
  switch (event.type) {
    case "hello":
      return { ...log, seq, connectedAt: event.at };
    case "session.opened":
    case "session.recovered":
      return {
        ...log,
        seq,
        sessionsSeq: log.sessionsSeq + 1,
        sessions: updateTrack(log, event.session, (track) => ({
          ...track,
          revision: event.revision,
          live: true,
        })),
      };
    case "session.closed":
    case "session.crashed":
      return {
        ...log,
        seq,
        sessionsSeq: log.sessionsSeq + 1,
        sessions: updateTrack(log, event.session, (track) => ({ ...track, live: false })),
      };
    case "state.changed": {
      const source = sourceOf(event.client, log.self);
      const change: StateChange = {
        seq,
        at: event.at,
        command: event.command,
        client: event.client,
        source,
        changed: event.changed,
      };
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, (track) => ({
          ...track,
          revision: event.revision,
          stateHash: event.stateHash ?? track.stateHash,
          lastChange: change,
          lastOutsideChange: source === "you" ? track.lastOutsideChange : change,
          outsideBySection: bySection(track.outsideBySection, change, source === "you"),
        })),
      };
    }
    case "snapshot.created":
      return {
        ...log,
        seq,
        sessions: updateTrack(log, event.session, (track) => ({
          ...track,
          snapshotsSeq: track.snapshotsSeq + 1,
        })),
      };
    case "command": {
      const entry: ActivityEntry = {
        seq,
        at: event.at,
        session: event.session,
        command: event.command,
        client: event.client ?? null,
        source: sourceOf(event.client, log.self),
        readOnly: event.readOnly,
        ok: event.ok,
        ms: event.ms,
        input: event.input,
        error: event.error,
        changed: event.changed ?? [],
        diff: event.diff ?? [],
        revision: event.revision,
        repeats: 1,
      };
      const touchesSnapshots = event.ok && event.command.startsWith("snapshot.");
      const touchesSessions = event.ok && event.command.startsWith("session.") && !event.readOnly;
      return {
        ...log,
        seq,
        activity: pushActivity(log.activity, entry),
        sessionsSeq: touchesSessions ? log.sessionsSeq + 1 : log.sessionsSeq,
        sessions:
          touchesSnapshots && event.session !== null
            ? updateTrack(log, event.session, (track) => ({
                ...track,
                snapshotsSeq: track.snapshotsSeq + 1,
              }))
            : log.sessions,
      };
    }
    case "render":
    case "export":
      return { ...log, seq };
  }
};

export const sessionTrack = (log: EventLog, session: string): SessionTrack =>
  log.sessions[session] ?? emptyTrack;

export type SectionId = "body" | "face" | "look" | "hair" | "clothing" | "pose" | "scene";

export const sectionForPath = (path: string): SectionId | undefined => {
  const [top = "", second = ""] = path.split(".");
  if (top === "targets" || top === "detail" || top === "ranges") return "body";
  if (top === "wardrobe") return "clothing";
  if (
    [
      "pose",
      "amount",
      "correctives",
      "angles",
      "translations",
      "digits",
      "poseOffsets",
      "poseGround",
      "animation",
    ].includes(top)
  ) {
    return "pose";
  }
  if (top === "head") return second === "lashes" ? "hair" : "face";
  if (top === "attachments" && second === "groom") return "hair";
  if (top === "look") {
    if (/^(hair|groom|brow|creatorLashes|lashes)/.test(second)) return "hair";
    if (second === "clothing") return "clothing";
    if (/^(light|backdrop|floor|exposure|key|fill|edge|ambient|rim)/.test(second)) return "scene";
    return "look";
  }
  return undefined;
};
