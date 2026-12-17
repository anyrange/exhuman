import { describe, expect, it } from "@effect/vitest";
import type { StateChange } from "~/state/eventLog";
import { makeLiveValue } from "./liveValue";
import { formatNumber, humanize, parseNumber, snapTo, stepForSpan } from "./numbers";
import { listNames } from "./OutsideBanner";
import { matches } from "./search";
import { currentPick, inputOf, type HistoryStep, type StepRole } from "./steps";
import { advance, touchedBy } from "./touched";
import { asOneStep, call } from "./useControl";

const change = (seq: number): StateChange => ({
  seq,
  at: "2026-01-01T00:00:00.000Z",
  command: "face.set",
  client: "mcp.claude",
  source: "mcp",
  changed: ["head.values"],
});

describe("numbers", () => {
  it("steps by whole units on wide ranges and by hundredths on narrow ones", () => {
    expect(stepForSpan(-100, 100)).toBe(1);
    expect(stepForSpan(-1, 1)).toBe(0.01);
  });

  it("snaps without floating point residue", () => {
    expect(snapTo(0.30000000000000004, 0.01)).toBe(0.3);
    expect(snapTo(12.6, 1)).toBe(13);
  });

  it("shows up to two decimals that the step would hide", () => {
    expect(formatNumber(50, 1)).toBe("50");
    expect(formatNumber(31.456, 1)).toBe("31.46");
    expect(formatNumber(0.5, 0.01)).toBe("0.50");
  });

  it("reads a decimal comma and a typographic minus, and rejects text", () => {
    expect(parseNumber(" −1,5 ")).toBe(-1.5);
    expect(parseNumber("")).toBeUndefined();
    expect(parseNumber("wide")).toBeUndefined();
  });

  it("turns field names into labels", () => {
    expect(humanize("bApplyFoundation")).toBe("Apply foundation");
    expect(humanize("SecondaryStrength")).toBe("Secondary strength");
  });
});

describe("search", () => {
  const control = { key: "lipsUpperLipVolume", label: "Upper lip volume", group: "Lips" };

  it("matches every word in any order across label, group, key and context", () => {
    expect(matches(control, "volume upper")).toBe(true);
    expect(matches(control, "upperLip")).toBe(true);
    expect(matches(control, "anatomy lip", "anatomy")).toBe(true);
    expect(matches(control, "lower volume")).toBe(false);
  });
});

describe("outside changes", () => {
  it("marks only the values that moved between two confirmed reads", () => {
    const seen = { values: { a: 1, b: 2 }, seq: 0, touched: {} };
    expect(advance(seen, { a: 1, b: 3 }, change(4))).toEqual({
      values: { a: 1, b: 3 },
      seq: 4,
      touched: { b: 4 },
    });
  });

  it("keeps earlier marks when another outside change follows", () => {
    const first = advance(
      { values: { a: 1, b: 2 }, seq: 0, touched: {} },
      { a: 9, b: 2 },
      change(1),
    );
    const second = advance(first, { a: 9, b: 8 }, change(2));
    expect(second.touched).toEqual({ a: 1, b: 2 });
    expect(touchedBy(second.touched, change(2))).toEqual(["b"]);
  });

  it("does not mark a person's own edit, and clears once nothing outside is pending", () => {
    const marked = { values: { a: 1, b: 2 }, seq: 4, touched: { b: 4 } };
    expect(advance(marked, { a: 5, b: 2 }, change(4)).touched).toEqual({ b: 4 });
    expect(advance(marked, { a: 5, b: 2 }, undefined).touched).toEqual({});
    expect(touchedBy({ a: 1 }, undefined)).toEqual([]);
  });

  it("ignores controls that were not listed before", () => {
    expect(advance({ values: {}, seq: 0, touched: {} }, { a: 1 }, change(1)).touched).toEqual({});
  });

  it("shortens long lists of names", () => {
    expect(listNames(["A", "B"])).toBe("A, B");
    expect(listNames(["A", "B", "C", "D"])).toBe("A, B and 2 more");
  });
});

describe("the preset behind the current values", () => {
  const step = (command: string, input: unknown, changed: ReadonlyArray<string>): HistoryStep => ({
    command,
    input,
    changed,
  });
  const role = (entry: HistoryStep): StepRole => {
    const { preset } = inputOf(entry);
    if (entry.command !== "pick") return { _tag: "Replaced" };
    return typeof preset === "string"
      ? { _tag: "Picked", id: preset, adjusted: false }
      : { _tag: "Adjusted" };
  };
  const picked = step("pick", { preset: "smile" }, ["head.expression"]);

  it("is the newest pick, adjusted when a tweak came later", () => {
    expect(currentPick([picked], "head.expression", role)).toEqual({
      id: "smile",
      adjusted: false,
    });
    expect(
      currentPick([step("pick", {}, ["head.expression.smile"]), picked], "head.expression", role),
    ).toEqual({ id: "smile", adjusted: true });
  });

  it("skips steps that touched something else", () => {
    const body = step("body.set", {}, ["targets.9"]);
    expect(currentPick([body, picked], "head.expression", role)?.id).toBe("smile");
  });

  it("is unknown after a step that replaced the values, even one reported only as a parent", () => {
    const loaded = step("preset.load", {}, ["$"]);
    const parent = step("snapshot.restore", {}, ["head"]);
    expect(currentPick([loaded, picked], "head.expression", role)).toBeUndefined();
    expect(currentPick([parent, picked], "head.expression", role)).toBeUndefined();
    expect(currentPick([], "head.expression", role)).toBeUndefined();
  });
});

describe("one undo step", () => {
  const first = call("face.set", { values: { noseLength: 0 } });
  const second = call("face.expression", { values: { smile: 0 } });

  it("sends a single call as it is and several as one run", () => {
    expect(asOneStep([])).toBeUndefined();
    expect(asOneStep([first])).toBe(first);
    expect(asOneStep([first, second])).toEqual({
      name: "run",
      input: {
        commands: [
          { command: "face.set", input: { values: { noseLength: 0 } } },
          { command: "face.expression", input: { values: { smile: 0 } } },
        ],
      },
    });
  });
});

const flush = () => new Promise<void>((done) => setTimeout(done, 0));

const setup = () => {
  const sent: Array<{ readonly value: number; readonly gesture: string }> = [];
  const replies: Array<(revision: number) => void> = [];
  const settled: Array<number> = [];
  const live = makeLiveValue<number>({
    send: (value, gesture) => {
      sent.push({ value, gesture });
      return new Promise((resolve) => replies.push(resolve));
    },
    settled: (revision) => settled.push(revision),
  });
  const land = async (revision: number) => {
    replies.shift()?.(revision);
    await flush();
  };
  return { live, sent, settled, land, values: () => sent.map((entry) => entry.value) };
};

describe("live values", () => {
  it("keeps one request in flight and sends only the latest value next", async () => {
    const { live, land, values } = setup();
    live.change(1);
    live.change(2);
    live.change(3);
    expect(values()).toEqual([1]);
    await land(1);
    expect(values()).toEqual([1, 3]);
  });

  it("uses one gesture per drag and reports the newest revision that landed", async () => {
    const { live, sent, settled, land } = setup();
    live.change(1);
    live.commit(4);
    await land(7);
    expect(settled).toEqual([]);
    await land(0);
    expect(settled).toEqual([7]);
    expect(new Set(sent.map((entry) => entry.gesture)).size).toBe(1);
    live.commit(5);
    await land(0);
    expect(settled).toEqual([7, 0]);
    expect(new Set(sent.map((entry) => entry.gesture)).size).toBe(2);
  });

  it("does not resend the value it just sent", async () => {
    const { live, land, values, settled } = setup();
    live.change(4);
    live.commit(4);
    await land(3);
    expect(values()).toEqual([4]);
    expect(settled).toEqual([3]);
  });
});
