import { describe, expect, it } from "@effect/vitest";
import { cameraFromOrbit, orbitFromCamera, pan, rotate, zoom } from "./orbit";

const close = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) =>
  a.forEach((value, index) => expect(value).toBeCloseTo(b[index] ?? Number.NaN, 3));

describe("orbit camera", () => {
  it("round-trips a camera", () => {
    const camera = { position: [1.2, 1.6, 2.4] as const, target: [0, 0.9, 0] as const };
    const back = cameraFromOrbit(
      orbitFromCamera({ position: [...camera.position], target: [...camera.target] }),
    );
    close(back.position, camera.position);
    close(back.target, camera.target);
  });

  it("rotates around the target at a fixed distance", () => {
    const orbit = orbitFromCamera({ position: [0, 1, 3], target: [0, 1, 0] });
    const turned = rotate(orbit, -100, 0);
    expect(turned.distance).toBeCloseTo(3);
    expect(turned.yaw).toBeGreaterThan(orbit.yaw);
    expect(rotate(orbit, 0, 10_000).pitch).toBeLessThanOrEqual(1.4);
  });

  it("clamps zoom", () => {
    const orbit = orbitFromCamera({ position: [0, 1, 3], target: [0, 1, 0] });
    expect(zoom(orbit, 1e6).distance).toBe(9);
    expect(zoom(orbit, -1e6).distance).toBe(0.3);
    expect(zoom(orbit, -100).distance).toBeLessThan(3);
  });

  it("pans the target in the view plane", () => {
    const orbit = orbitFromCamera({ position: [0, 1, 3], target: [0, 1, 0] });
    const moved = pan(orbit, 0, 100);
    expect(moved.target[1]).toBeGreaterThan(1);
    expect(moved.target[2]).toBeCloseTo(0);
  });
});
