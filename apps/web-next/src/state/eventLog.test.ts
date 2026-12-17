import { describe, expect, it } from "@effect/vitest";
import type { DaemonEvent } from "@exhuman/contracts";
import {
  ACTIVITY_LIMIT,
  emptyLog,
  reduceEvent,
  sectionForPath,
  sessionTrack,
  sourceOf,
  type EventLog,
} from "./eventLog";

const SELF = "web.self0001";
const at = "2026-12-17T10:00:00.000Z";

const reduce = (events: ReadonlyArray<unknown>, log: EventLog = emptyLog(SELF)) =>
  events.reduce<EventLog>((current, event) => reduceEvent(current, event as DaemonEvent), log);

const command = (fields: Record<string, unknown>) => ({
  type: "command",
  session: "hero",
  at,
  command: "body.set",
  client: "mcp.claude",
  readOnly: false,
  ms: 12,
  input: { values: { waist: 70 } },
  ok: true,
  ...fields,
});

const changed = (client: string | null, paths: ReadonlyArray<string>, revision = 1) => ({
  type: "state.changed",
  session: "hero",
  at,
  revision,
  command: "body.set",
  client,
  changed: paths,
});

describe("event log reducer", () => {
  it("marks the connection on hello", () => {
    expect(reduce([{ type: "hello", session: null, at }]).connectedAt).toBe(at);
  });

  it("classifies clients by label", () => {
    expect(sourceOf(SELF, SELF)).toBe("you");
    expect(sourceOf("web.other", SELF)).toBe("web");
    expect(sourceOf("cli", SELF)).toBe("cli");
    expect(sourceOf("mcp.claude", SELF)).toBe("mcp");
    expect(sourceOf("robot", SELF)).toBe("agent");
    expect(sourceOf(null, SELF)).toBe("daemon");
  });

  it("records commands newest first with their outcome", () => {
    const log = reduce([
      command({
        diff: [{ path: "targets.9", from: 66, to: 70 }],
        changed: ["targets.9"],
        revision: 1,
      }),
      command({
        client: "cli",
        ok: false,
        input: { values: { waist: 500 } },
        error: { code: "invalid_input", message: "Waist must be between 55 and 120" },
      }),
    ]);
    expect(log.activity.map((entry) => [entry.source, entry.ok])).toEqual([
      ["cli", false],
      ["mcp", true],
    ]);
    expect(log.activity[1]?.diff).toEqual([{ path: "targets.9", from: 66, to: 70 }]);
    expect(log.activity[0]?.error?.code).toBe("invalid_input");
  });

  it("collapses repeated identical reads", () => {
    const read = command({ command: "body.params", readOnly: true, input: {} });
    const log = reduce([read, read, read]);
    expect(log.activity).toHaveLength(1);
    expect(log.activity[0]?.repeats).toBe(3);
  });

  it("keeps the activity bounded", () => {
    const events = Array.from({ length: ACTIVITY_LIMIT + 20 }, (_, index) =>
      command({ input: { values: { waist: index } } }),
    );
    expect(reduce(events).activity).toHaveLength(ACTIVITY_LIMIT);
  });

  it("tracks the revision and separates outside changes from our own", () => {
    const log = reduce([changed("mcp.claude", ["targets.9"], 1), changed(SELF, ["targets.11"], 2)]);
    const track = sessionTrack(log, "hero");
    expect(track.revision).toBe(2);
    expect(track.lastChange?.changed).toEqual(["targets.11"]);
    expect(track.lastOutsideChange?.changed).toEqual(["targets.9"]);
    expect(track.lastOutsideChange?.source).toBe("mcp");
  });

  it("remembers the last outside change per section until we edit there", () => {
    const before = reduce([
      changed("cli", ["targets.9"], 1),
      changed("mcp.claude", ["look.hairColor"], 2),
    ]);
    expect(sessionTrack(before, "hero").outsideBySection.body?.source).toBe("cli");
    const log = reduce([changed(SELF, ["targets.10"], 3)], before);
    const { outsideBySection } = sessionTrack(log, "hero");
    expect(outsideBySection.body).toBeUndefined();
    expect(outsideBySection.hair?.source).toBe("mcp");
    expect(outsideBySection.scene).toBeUndefined();
  });

  it("bumps snapshot and session counters", () => {
    const log = reduce([
      { type: "snapshot.created", session: "hero", at, revision: 1, name: "a" },
      command({ command: "snapshot.delete", readOnly: true, input: { name: "a" } }),
      command({ command: "session.open", session: null, input: { name: "b" } }),
      { type: "session.closed", session: "b", at, revision: 0 },
    ]);
    expect(sessionTrack(log, "hero").snapshotsSeq).toBe(2);
    expect(log.sessionsSeq).toBe(2);
    expect(sessionTrack(log, "b").live).toBe(false);
  });

  it("maps state paths to sections", () => {
    expect(sectionForPath("targets.9")).toBe("body");
    expect(sectionForPath("wardrobe.items")).toBe("clothing");
    expect(sectionForPath("look.hairColor")).toBe("hair");
    expect(sectionForPath("look.lightMood")).toBe("scene");
    expect(sectionForPath("look.skinTone")).toBe("look");
    expect(sectionForPath("head.shape")).toBe("face");
    expect(sectionForPath("pose.preset")).toBe("pose");
    expect(sectionForPath("extra")).toBeUndefined();
  });
});
