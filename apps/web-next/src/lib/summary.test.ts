import { describe, expect, it } from "@effect/vitest";
import { inputSummary, summariseValue } from "./summary";

describe("summaries", () => {
  it("shows short values and counts long ones", () => {
    expect(summariseValue(12.34567)).toBe("12.346");
    for (const nothing of [null, undefined, "", {}]) expect(summariseValue(nothing)).toBe("none");
    expect(summariseValue([1, 0, 20])).toBe("[1 0 20]");
    expect(summariseValue([1, 2, 3, 4])).toBe("4 items");
    expect(summariseValue({ a: 1, b: 2, c: 3 })).toBe("3 values");
    expect(summariseValue("x".repeat(200))).toHaveLength(32);
  });

  it("says in words what the daemon already cut out", () => {
    expect(summariseValue("<array 900 chars>")).toBe("a list");
    expect(summariseValue("<object 4000 chars>")).toBe("a group of values");
  });

  it("lists a command's input by name and counts past four", () => {
    expect(inputSummary({ values: { waist: 70 } })).toBe("waist=70");
    expect(inputSummary({ region: "breasts", side: "left", values: { size: 4 } })).toBe(
      "region=breasts side=left size=4",
    );
    expect(inputSummary({ values: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } })).toBe(
      "a=1 b=2 c=3 d=4 and 2 more",
    );
    expect(inputSummary({})).toBe("");
  });
});
