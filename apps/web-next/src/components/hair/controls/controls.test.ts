import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { decodeCatalog } from "./catalog";
import { summarise } from "./OutsideNote";
import { COALESCE_LIMIT, coalesceKey } from "./useConfirmedValue";
import { changedKeys, latestUnder } from "./useTouched";

describe("coalesceKey", () => {
  it("stays within the contract's limit and keeps each gesture distinct", () => {
    const name = "fit.".padEnd(120, "x");
    const first = coalesceKey(name, "gesture-1");
    assert.strictEqual(first.length, COALESCE_LIMIT);
    assert.notStrictEqual(first, coalesceKey(name, "gesture-2"));
    assert.strictEqual(coalesceKey("groom.curl", "g1"), "groom.curl.g1");
  });
});

describe("changedKeys", () => {
  it("names values that changed, appeared or went away", () => {
    assert.deepStrictEqual(changedKeys({ a: 1, b: "x", c: true }, { a: 1, b: "y", d: null }), [
      "b",
      "c",
      "d",
    ]);
  });
});

describe("latestUnder", () => {
  it("finds the newest change below a prefix", () => {
    const ticks = { "tee/whole/color": 2, "tee/visible": 5, "tee-2/visible": 9 };
    assert.strictEqual(latestUnder(ticks, "tee/"), 5);
    assert.isUndefined(latestUnder(ticks, "cap/"));
  });
});

describe("summarise", () => {
  it("names two things and counts the rest", () => {
    assert.strictEqual(summarise(["curl"]), "curl");
    assert.strictEqual(summarise(["curl", "volume", "curl", "gloss", "frizz"]), "curl, volume +2");
  });
});

describe("decodeCatalog", () => {
  it.effect("reads the rows of the kind it asked for", () =>
    Effect.gen(function* () {
      const rows = yield* decodeCatalog("fabrics", { fabrics: [{ id: "wool", extra: 1 }] });
      assert.deepStrictEqual(rows, [{ id: "wool" }]);
      assert.deepStrictEqual(yield* decodeCatalog("fabrics", {}), []);
    }),
  );

  it.effect("fails with the command's name when a row has another shape", () =>
    Effect.gen(function* () {
      const error = yield* decodeCatalog("garments", { garments: [{ id: 4 }] }).pipe(Effect.flip);
      assert.strictEqual(error._tag, "UnexpectedOutput");
      assert.strictEqual(error.command, "catalog.list");
    }),
  );
});
