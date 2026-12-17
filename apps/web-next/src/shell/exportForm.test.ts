import { describe, expect, it } from "vite-plus/test";
import { exportInput, glbLine, hasRig, isTextured } from "./exportForm";

describe("export form", () => {
  it("sends a texture size only with formats that carry textures", () => {
    expect(exportInput({ format: "faceMaps", resolution: 4096, out: " " })).toEqual({
      format: "faceMaps",
      resolution: 4096,
    });
    expect(exportInput({ format: "csv", resolution: 4096, out: " ~/a.csv " })).toEqual({
      format: "csv",
      out: "~/a.csv",
    });
    expect(isTextured("obj")).toBe(false);
  });

  it("knows whether the character has an animation rig", () => {
    expect(hasRig(["pose", "rig"])).toBe(true);
    expect(hasRig(["pose"])).toBe(false);
    expect(hasRig({ rig: 1 })).toBe(false);
  });

  it("summarises a model and stays quiet about shapes it does not know", () => {
    expect(glbLine({ meshes: 1, skins: 1, joints: [24], materials: 2, nodes: 9 })).toBe(
      "1 mesh, 1 skin, 24 joints, 2 materials",
    );
    expect(glbLine({ meshes: "many" })).toBeUndefined();
    expect(glbLine(undefined)).toBeUndefined();
  });
});
