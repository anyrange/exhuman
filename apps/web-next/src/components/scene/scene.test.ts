import { LIGHT_CONTROLS, NAMED_VIEWS, type LightControl } from "@exhuman/contracts";
import { describe, expect, it } from "vite-plus/test";
import { framingOf, requestFor } from "./framing";
import { changedLights, groupLights, initialLight, lightStep, moodGradient } from "./lights";
import { sceneNames } from "./SceneSection";

const controls: ReadonlyArray<LightControl> = Object.entries(LIGHT_CONTROLS).map(
  ([key, { initial, ...control }]) => ({ key, ...control, value: initial }),
);

const extra: LightControl = {
  key: "haze",
  label: "Haze",
  unit: "%",
  min: 10,
  max: 90,
  value: 10,
};

describe("lights", () => {
  it("gives every control a row, unknown ones last", () => {
    const groups = groupLights([extra, ...controls]);
    expect(groups.map(({ name }) => name)).toEqual(["Direction", "Levels", "Key light", "Other"]);
    expect(groups.flatMap((group) => group.controls)).toHaveLength(controls.length + 1);
    expect(groupLights(controls)).toHaveLength(3);
  });

  it("finds what differs from the defaults", () => {
    expect(changedLights([extra, ...controls])).toEqual([]);
    const moved = controls.map((control) =>
      control.key === "exposure" ? { ...control, value: 0.05 } : control,
    );
    expect(changedLights(moved).map(({ key }) => key)).toEqual(["exposure"]);
    expect(initialLight(extra)).toBe(10);
  });

  it("uses fine steps for short ranges only", () => {
    expect(controls.filter((control) => lightStep(control) < 1).map(({ key }) => key)).toEqual([
      "exposure",
    ]);
  });

  it("has no swatch for a mood it does not know", () => {
    expect(moodGradient("sand")).toContain("linear-gradient");
    expect(moodGradient("aurora")).toBeUndefined();
    expect(moodGradient(null)).toBeUndefined();
  });

  it("names outside changes", () => {
    expect(sceneNames(["look.light", "look.keyPower", "look.hairColor"], controls)).toEqual([
      "the mood",
      "Key light",
    ]);
  });
});

describe("framing", () => {
  it("round-trips every angle and crop", () => {
    for (const angle of [
      "front",
      "threeQuarter",
      "left",
      "right",
      "back",
      "top",
      "bottom",
    ] as const)
      for (const crop of ["full", "head", "eyes", "torso", "legs"] as const)
        expect(framingOf(requestFor({ view: "front", width: 512 }, { angle, crop }))).toEqual({
          angle,
          crop,
        });
  });

  it("uses a named view when one fits and drops the free camera", () => {
    const free = { camera: { position: [0, 1, 2], target: [0, 1, 0] }, width: 512 } as const;
    expect(framingOf(free)).toBeUndefined();
    expect(requestFor(free, { angle: "front", crop: "head" })).toEqual({
      view: "face",
      width: 512,
    });
    expect(requestFor(free, { angle: "bottom", crop: "full" })).toEqual({
      view: "top",
      angle: "bottom",
      crop: "full",
      width: 512,
    });
    expect(NAMED_VIEWS.face).toEqual({ view: "front", crop: "head" });
  });
});
