import { assert, describe, it } from "@effect/vitest";
import { hexToHsv, hexToInt, hsvToHex, intToHex, linearToHex, parseHex } from "./color";

describe("color", () => {
  it("reads the ways people type a hex color", () => {
    assert.strictEqual(parseHex("#B2532A"), "#b2532a");
    assert.strictEqual(parseHex(" b2532a "), "#b2532a");
    assert.strictEqual(parseHex("#fa0"), "#ffaa00");
    assert.isUndefined(parseHex("brown"));
    assert.isUndefined(parseHex("#12345"));
  });

  it("keeps leading zeros when a color travels as a number", () => {
    assert.strictEqual(intToHex(hexToInt("#00070f")), "#00070f");
  });

  it("round-trips colors through hue, saturation and brightness", () => {
    for (const hex of [
      "#000000",
      "#ffffff",
      "#808080",
      "#b2532a",
      "#2f5d73",
      "#5b4a86",
      "#24503f",
    ]) {
      assert.strictEqual(hsvToHex(hexToHsv(hex)), hex);
    }
    assert.deepStrictEqual(hexToHsv("#ff0000"), { h: 0, s: 100, v: 100 });
    assert.strictEqual(Math.round(hexToHsv("#ff00aa").h), 320);
  });

  it("encodes linear channels as sRGB and clips what is out of range", () => {
    assert.strictEqual(linearToHex([1, 1, 1, 1]), "#ffffff");
    assert.strictEqual(linearToHex([0.2158605, 0, 2, 1]), "#8000ff");
  });
});
