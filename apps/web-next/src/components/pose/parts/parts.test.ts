import { assert, it } from "@effect/vitest";
import { FeatureUnavailable, InvalidInput } from "@exhuman/contracts";
import * as Effect from "effect/Effect";
import { describe, expect } from "vite-plus/test";
import { decodeCatalog, humanize, labelOf } from "./catalog";
import { fillSpan } from "./OriginSlider";
import { problemOf } from "./problem";
import { caughtUp } from "./sync";
import { touches } from "./useOutside";

describe("catalogs", () => {
  it.effect("reads the entries of the requested kind", () =>
    Effect.gen(function* () {
      const clips = yield* decodeCatalog("clips", {
        clips: [{ id: "Idle", seconds: 8, extra: 1 }],
      });
      assert.deepStrictEqual(clips, [{ id: "Idle", seconds: 8 }]);
      assert.deepStrictEqual(yield* decodeCatalog("poses", {}), []);
    }),
  );

  it.effect("fails as unexpected output, which the sections show as generic forms", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(decodeCatalog("poses", { poses: ["study"] }));
      assert.strictEqual(error._tag, "UnexpectedOutput");
    }),
  );

  it("labels entries that have no name", () => {
    expect(humanize("softBox")).toBe("Soft box");
    expect(labelOf({ id: "a", name: "A-pose" })).toBe("A-pose");
  });
});

describe("fillSpan", () => {
  it("fills from zero in the direction of the value", () => {
    expect(fillSpan(90, -180, 180)).toEqual({ left: 50, width: 25 });
    expect(fillSpan(-90, -180, 180)).toEqual({ left: 25, width: 25 });
    expect(fillSpan(30, 0, 100)).toEqual({ left: 0, width: 30 });
  });
});

describe("touches", () => {
  it("matches a path and what is below it, not its namesakes", () => {
    expect(touches(["angles.head"], ["angles.head"])).toBe(true);
    expect(touches(["look.floor.x"], ["look.floor"])).toBe(true);
    expect(touches(["digits.gripper"], ["digits.grip"])).toBe(false);
  });
});

describe("caughtUp", () => {
  it("waits for a finished read of the awaited revision", () => {
    const sync = { session: "hero", revision: 4, synced: true };
    expect(caughtUp(sync, undefined)).toBe(false);
    expect(caughtUp(sync, 5)).toBe(false);
    expect(caughtUp(sync, 4)).toBe(true);
    expect(caughtUp({ ...sync, synced: false }, 4)).toBe(false);
  });
});

describe("problemOf", () => {
  it("prefers the issue on the field over the whole message", () => {
    const problem = problemOf(
      new InvalidInput({
        reason: "Invalid input for pose.set: amount: too big",
        command: "pose.set",
        issues: [{ path: "amount", message: "too big" }],
      }),
    );
    expect(problem).toEqual({ message: "too big", unavailable: false });
  });

  it("tells an unavailable feature from a wrong value", () => {
    const problem = problemOf(new FeatureUnavailable({ feature: "clips", reason: "No clips." }));
    expect(problem).toEqual({ message: "No clips.", unavailable: true });
  });
});
