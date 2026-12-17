import { describe, expect, it } from "@effect/vitest";
import { freeName, nameProblem, projectPath } from "./sessions";

describe("session names", () => {
  it("offers the first free name", () => {
    expect(freeName([])).toBe("character-1");
    expect(freeName(["hero", "character-1", "character-3"])).toBe("character-2");
  });

  it("says why a name cannot be used", () => {
    expect(nameProblem("hero-2", ["hero"])).toBeUndefined();
    expect(nameProblem("hero", ["hero"])).toContain("already exists");
    expect(nameProblem("-hero", [])).toContain("letters, digits");
    expect(nameProblem("a b", [])).toContain("letters, digits");
  });
});

describe("project paths", () => {
  it("offers the last path, then the home folder, then nothing", () => {
    expect(projectPath("hero", "/work/hero.exhuman", "/home/.exhuman")).toBe("/work/hero.exhuman");
    expect(projectPath("hero", null, "/home/.exhuman")).toBe("/home/.exhuman/hero.exhuman");
    expect(projectPath("hero", undefined, undefined)).toBe("");
  });
});
