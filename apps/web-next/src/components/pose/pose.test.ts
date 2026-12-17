import { HAND_CONTROLS, HAND_PRESETS, POSE_JOINTS } from "@exhuman/contracts";
import * as Result from "effect/Result";
import { describe, expect, it } from "vite-plus/test";
import type { ActivityEntry } from "~/state/eventLog";
import { FIGURES, figurePoints } from "./figure";
import { digitValue, setKeys } from "~/components/digits/digits";
import { playbackOf } from "./playback";
import {
  activePreset,
  adjustedJoints,
  changedNames,
  decodePoseState,
  hasAdjustments,
  withAxis,
} from "./state";

const raw = {
  pose: "relaxed",
  amount: 80,
  correctives: true,
  angles: { head: [0, 10, 0] },
  translations: { head: [0, 0.01, 0], hand_l: [0.02, 0, 0] },
  poseOffsets: null,
  digits: { grip: 40, left: {}, right: { grip: 0 } },
  look: "<12 keys>",
};

const HAND_KEYS = HAND_CONTROLS.map((control) => control.key);

describe("pose state", () => {
  it("decodes the pruned editor state and ignores the rest of it", () => {
    const state = Result.getOrThrow(decodePoseState(raw));
    expect(state).not.toHaveProperty("look");
    expect(adjustedJoints(state)).toEqual(["head", "hand_l"]);
    expect(hasAdjustments(state)).toBe(true);
  });

  it("says what it could not read", () => {
    const failed = decodePoseState({ ...raw, amount: "lots" });
    expect(Result.isFailure(failed) && failed.failure).toContain("amount");
  });

  it("lets a side overrule the shared digit value, zero included", () => {
    const { digits } = Result.getOrThrow(decodePoseState(raw));
    expect(digitValue(digits, "left", "grip")).toBe(40);
    expect(digitValue(digits, "right", "grip")).toBe(0);
    expect(digitValue(digits, "left", "pinch")).toBe(0);
    expect(setKeys(digits, "both", HAND_KEYS)).toEqual(["grip"]);
    expect(setKeys(digits, "right", HAND_KEYS)).toEqual([]);
  });

  it("recognises every hand preset from its values", () => {
    for (const [id, values] of Object.entries(HAND_PRESETS))
      expect(
        activePreset({ left: {}, right: {}, ...values }, "both", HAND_CONTROLS, HAND_PRESETS),
      ).toBe(id);
    expect(activePreset({ left: {}, right: {} }, "both", HAND_CONTROLS, HAND_PRESETS)).toBe(
      "neutral",
    );
    expect(
      activePreset({ left: {}, right: {}, grip: 1 }, "both", HAND_CONTROLS, HAND_PRESETS),
    ).toBeUndefined();
  });

  it("changes one axis and keeps the others", () => {
    expect(withAxis([1, 2, 3], 1, 9)).toEqual([1, 9, 3]);
  });
});

const entry = (
  seq: number,
  command: string,
  input: unknown,
  rest: Partial<ActivityEntry> = {},
): ActivityEntry => ({
  seq,
  at: "2026-01-01T00:00:00.000Z",
  session: "hero",
  command,
  client: "cli",
  source: "cli",
  readOnly: false,
  ok: true,
  ms: 1,
  input,
  error: undefined,
  changed: [],
  diff: [],
  revision: undefined,
  coalesce: undefined,
  repeats: 1,
  ...rest,
});

describe("playback from the event log", () => {
  const play = entry(1, "animation.play", { clip: "Idle", time: 1.5, play: true });

  it("reports the newest clip and who put it up", () => {
    expect(playbackOf([play], "hero")).toEqual({
      clip: "Idle",
      time: 1.5,
      playing: true,
      source: "cli",
      client: "cli",
    });
    expect(playbackOf([play], "other")).toBeUndefined();
  });

  it("ends with a stop, a new pose or anything that rebuilds the figure", () => {
    for (const [command, input] of [
      ["animation.stop", {}],
      ["pose.set", { pose: "t" }],
      ["undo", {}],
      ["redo", {}],
      ["snapshot.restore", { name: "a" }],
      ["session.reset", {}],
    ] as const)
      expect(playbackOf([entry(2, command, input), play], "hero"), command).toBeUndefined();
  });

  it("survives edits that do not change the pose, and failures", () => {
    const edits = [
      entry(4, "animation.stop", {}, { ok: false }),
      entry(3, "pose.set", { amount: 50 }),
      entry(2, "body.set", { values: { waist: 70 } }),
      play,
    ];
    expect(playbackOf(edits, "hero")?.clip).toBe("Idle");
  });
});

describe("names of outside changes", () => {
  it("names what changed in the words the panel uses", () => {
    expect(changedNames(["pose", "angles.head", "translations.head", "digits.right.grip"])).toEqual(
      ["the pose", POSE_JOINTS.find(({ id }) => id === "head")?.label, "Gesture grip"],
    );
    expect(changedNames(["digits.right"])).toEqual(["hands or feet"]);
    expect(changedNames(["look.light"])).toEqual([]);
  });
});

describe("pose figures", () => {
  it("keeps every figure inside its picture, standing on the ground", () => {
    for (const [id, figure] of Object.entries(FIGURES)) {
      const points = figurePoints(figure);
      const all = [
        points.head,
        points.neck,
        points.pelvis,
        ...points.arms.flat(),
        ...points.legs.flat(),
      ];
      for (const [x, y] of all) {
        expect(x, id).toBeGreaterThanOrEqual(-3);
        expect(x, id).toBeLessThanOrEqual(27);
        expect(y, id).toBeGreaterThanOrEqual(1);
        expect(y, id).toBeLessThanOrEqual(36.001);
      }
      expect(Math.max(...points.legs.map(([, , foot]) => foot[1])), id).toBeCloseTo(36);
    }
  });
});
