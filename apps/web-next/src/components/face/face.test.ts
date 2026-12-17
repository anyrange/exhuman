import { describe, expect, it } from "@effect/vitest";
import type { FaceParams } from "@exhuman/contracts";
import { gazeAt, gazeKey } from "./GazePad";
import {
  currentExpression,
  faceControls,
  faceEdit,
  faceValues,
  groupFace,
  isSet,
  resetFace,
  visibleGroups,
  type FaceView,
} from "./model";

const params: FaceParams = {
  shape: [
    { key: "noseLength", label: "Nose length", group: "Nose", min: -100, max: 100, value: 20 },
    { key: "jawWidth", label: "Jaw width", group: "Jaw", min: -100, max: 100, value: 0 },
  ],
  anatomy: {
    Nose: [{ key: "tipWidth", label: "Tip width", min: -100, max: 100, left: 5, right: 0 }],
    Lips: [{ key: "lipRoll", label: "Lip roll", min: -100, max: 100, left: 0, right: 0 }],
  },
  expression: {
    presets: ["neutral", "smile"],
    channels: [{ key: "smile", label: "Smile", group: "Mouth", min: 0, max: 1, value: 0.7 }],
    gaze: { x: 0, y: 0 },
  },
};
const controls = faceControls(params);
const byId = (id: string) => {
  const found = controls.find((control) => control.id === id);
  if (found === undefined) throw new Error(`missing ${id}`);
  return found;
};
const view = (patch: Partial<FaceView> = {}): FaceView => ({
  kind: "shape",
  group: undefined,
  query: "",
  onlySet: false,
  ...patch,
});
const shown = (patch: Partial<FaceView>) =>
  visibleGroups(controls, view(patch)).flatMap((group) =>
    group.controls.map((control) => control.id),
  );

describe("face controls", () => {
  it("puts all three sections in one list with ids that cannot collide", () => {
    expect(controls.map((control) => control.id)).toEqual([
      "shape:noseLength",
      "shape:jawWidth",
      "anatomy:tipWidth",
      "anatomy:lipRoll",
      "expression:smile",
    ]);
    expect(byId("expression:smile").step).toBe(0.01);
    expect(byId("anatomy:tipWidth")).toMatchObject({ group: "Nose", left: 5, right: 0, step: 1 });
  });

  it("copes with sections the daemon left out", () => {
    expect(faceControls({})).toEqual([]);
  });

  it("counts a control as set when either side differs from zero", () => {
    expect(controls.filter(isSet).map((control) => control.id)).toEqual([
      "shape:noseLength",
      "anatomy:tipWidth",
      "expression:smile",
    ]);
  });

  it("notices a change on one side only", () => {
    expect(faceValues(controls)["anatomy:tipWidth"]).toBe("5|0");
  });

  it("keeps same-named groups of different kinds apart", () => {
    expect(groupFace(controls).map((group) => group.id)).toEqual([
      "shape:Nose",
      "shape:Jaw",
      "anatomy:Nose",
      "anatomy:Lips",
      "expression:Mouth",
    ]);
  });
});

describe("finding face controls", () => {
  it("shows one kind, narrowed to a region", () => {
    expect(shown({ kind: "anatomy" })).toEqual(["anatomy:tipWidth", "anatomy:lipRoll"]);
    expect(shown({ kind: "anatomy", group: "Lips" })).toEqual(["anatomy:lipRoll"]);
  });

  it("searches every kind whatever tab is open", () => {
    expect(shown({ query: "nose" })).toEqual(["shape:noseLength", "anatomy:tipWidth"]);
    expect(shown({ query: "zzz" })).toEqual([]);
  });

  it("can show only what is set, also within a search", () => {
    expect(shown({ kind: "anatomy", onlySet: true })).toEqual(["anatomy:tipWidth"]);
    expect(shown({ query: "width", onlySet: true })).toEqual(["anatomy:tipWidth"]);
  });
});

describe("face edits", () => {
  it("goes through the command that owns the control", () => {
    expect(faceEdit(byId("shape:noseLength"), 30, "left")).toEqual({
      name: "face.set",
      input: { values: { noseLength: 30 } },
    });
    expect(faceEdit(byId("anatomy:tipWidth"), 30, "left")).toEqual({
      name: "face.set",
      input: { values: { tipWidth: 30 }, anatomy: true, side: "left" },
    });
    expect(faceEdit(byId("expression:smile"), 0.2, "left")).toEqual({
      name: "face.expression",
      input: { values: { smile: 0.2 } },
    });
  });

  it("resets only what is set, and a mixed set as one step", () => {
    expect(resetFace([byId("shape:jawWidth")])).toBeUndefined();
    expect(resetFace([byId("anatomy:tipWidth"), byId("anatomy:lipRoll")])).toEqual({
      name: "face.set",
      input: { values: { tipWidth: 0 }, anatomy: true, side: "both" },
    });
    expect(resetFace(controls)?.name).toBe("run");
  });
});

describe("the current expression", () => {
  const smile = {
    command: "face.expression",
    input: { preset: "smile" },
    changed: ["head.expression.smile"],
  };

  it("is neutral whenever every channel is at zero", () => {
    expect(currentExpression([byId("shape:noseLength")], [smile])).toEqual({
      id: "neutral",
      adjusted: false,
    });
  });

  it("comes from history, and a gaze change counts as an adjustment", () => {
    expect(currentExpression(controls, [smile])).toEqual({ id: "smile", adjusted: false });
    const gaze = {
      command: "face.expression",
      input: { gaze: [0.2, 0] },
      changed: ["head.expression.lookX"],
    };
    expect(currentExpression(controls, [gaze, smile])).toEqual({ id: "smile", adjusted: true });
    expect(currentExpression(controls, [])).toBeUndefined();
  });
});

describe("gaze", () => {
  const box = { left: 100, top: 50, width: 200, height: 80 };

  it("maps the pad to the character's own left and right", () => {
    expect(gazeAt({ x: 200, y: 90 }, box)).toEqual([0, 0]);
    expect(gazeAt({ x: 100, y: 50 }, box)).toEqual([1, 1]);
    expect(gazeAt({ x: 900, y: 900 }, box)).toEqual([-1, -1]);
  });

  it("moves with the arrow keys towards where they point and stops at the edge", () => {
    expect(gazeKey([0, 0], "ArrowLeft", false)).toEqual([0.05, 0]);
    expect(gazeKey([0, 0.95], "ArrowUp", true)).toEqual([0, 1]);
    expect(gazeKey([0.4, 0.2], "Home", false)).toEqual([0, 0]);
    expect(gazeKey([0, 0], "a", false)).toBeUndefined();
  });
});
