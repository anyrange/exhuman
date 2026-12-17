import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { digitValues, setKeys } from "./digits";
import { polishColor, polishValues } from "./ShapePanel";
import { FOOT_SHAPES, HAND_SHAPES, shapeRow, type ShapeControl } from "./shapes";

const table = fileURLToPath(new URL("../../../../../src/extremities/controls.js", import.meta.url));

interface EditorControl extends Omit<ShapeControl, "key"> {
  readonly id: string;
  readonly area: string;
  readonly kind: string;
}

const byKey = (controls: ReadonlyArray<ShapeControl>) =>
  controls.toSorted((a, b) => a.key.localeCompare(b.key));

describe.skipIf(!existsSync(table))("hand and foot shape controls", () => {
  it("match the editor's", async () => {
    const { digitControls } = (await import(pathToFileURL(table).href)) as {
      readonly digitControls: ReadonlyArray<EditorControl>;
    };
    const shapesIn = (area: string) =>
      digitControls
        .filter((control) => control.area === area && control.kind === "shape")
        .map(({ id, label, group, min, max, step, unit }) => ({
          key: id,
          label,
          group,
          min,
          max,
          step,
          unit,
        }));
    assert.deepStrictEqual(byKey(HAND_SHAPES), byKey(shapesIn("Hands")));
    assert.deepStrictEqual(byKey(FOOT_SHAPES), byKey(shapesIn("Feet")));
  });
});

describe("digit values", () => {
  const digits = { palmWidth: 4, left: { palmWidth: 0 }, right: { thenar: 1.5 } };

  it("counts a control once when either side has it", () => {
    assert.deepStrictEqual(setKeys(digits, "both", ["palmWidth", "thenar", "palmDepth"]), [
      "palmWidth",
      "thenar",
    ]);
    assert.deepStrictEqual(setKeys(digits, "left", ["palmWidth", "thenar"]), []);
  });

  it("compares both sides", () => {
    assert.deepStrictEqual(digitValues(digits, ["palmWidth"]), { "digits.palmWidth": "0|4" });
  });
});

describe("nail polish color", () => {
  it("round-trips through its three channels", () => {
    const values = polishValues("toePlate", "#c8102e");
    assert.deepStrictEqual(values, { toePlateRed: 200, toePlateGreen: 16, toePlateBlue: 46 });
    assert.strictEqual(polishColor(values, "left", "toePlate"), "#c8102e");
  });

  it("is unset without channels, and shows on one row", () => {
    assert.strictEqual(polishColor({}, "left", "toePlate"), null);
    assert.strictEqual(shapeRow("fingerPlateGreen"), "fingerPlateColor");
    assert.strictEqual(shapeRow("toePlateGloss"), "toePlateGloss");
  });
});
