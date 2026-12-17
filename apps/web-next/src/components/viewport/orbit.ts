import type { Vec3, Viewpoint } from "@exhuman/contracts";

export interface Orbit {
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
  readonly target: Vec3;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const orbitFromCamera = (camera: Pick<Viewpoint, "position" | "target">): Orbit => {
  const [px, py, pz] = camera.position;
  const [tx, ty, tz] = camera.target;
  const dx = px - tx;
  const dy = py - ty;
  const dz = pz - tz;
  const distance = Math.max(0.05, Math.hypot(dx, dy, dz));
  return {
    yaw: Math.atan2(dx, dz),
    pitch: Math.asin(clamp(dy / distance, -1, 1)),
    distance,
    target: camera.target,
  };
};

const round = (value: number) => Math.round(value * 1e4) / 1e4;

export const cameraFromOrbit = (orbit: Orbit) => {
  const [tx, ty, tz] = orbit.target;
  const flat = Math.cos(orbit.pitch) * orbit.distance;
  const position: Vec3 = [
    round(tx + Math.sin(orbit.yaw) * flat),
    round(ty + Math.sin(orbit.pitch) * orbit.distance),
    round(tz + Math.cos(orbit.yaw) * flat),
  ];
  return { position, target: orbit.target };
};

export const rotate = (orbit: Orbit, dx: number, dy: number): Orbit => ({
  ...orbit,
  yaw: orbit.yaw - dx * 0.008,
  pitch: clamp(orbit.pitch + dy * 0.006, -1.2, 1.4),
});

export const zoom = (orbit: Orbit, delta: number): Orbit => ({
  ...orbit,
  distance: clamp(orbit.distance * Math.exp(delta * 0.0015), 0.3, 9),
});

export const pan = (orbit: Orbit, dx: number, dy: number): Orbit => {
  const scale = orbit.distance * 0.0016;
  const rightX = Math.cos(orbit.yaw);
  const rightZ = -Math.sin(orbit.yaw);
  const [tx, ty, tz] = orbit.target;
  return {
    ...orbit,
    target: [
      round(tx - dx * scale * rightX),
      round(ty + dy * scale),
      round(tz - dx * scale * rightZ),
    ],
  };
};
