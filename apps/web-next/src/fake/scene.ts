import type { FrameRequest, Vec3, Viewpoint } from "@exhuman/contracts";
import { NAMED_VIEWS, type Crop, type NamedView, type ViewAngle } from "@exhuman/contracts";
import { solve } from "./bodyModel";
import type { FakeState } from "./document";

export interface Ring {
  readonly center: Vec3;
  readonly rx: number;
  readonly rz: number;
  readonly tilt?: number;
  readonly tone: "body" | "cloth" | "hair";
}

export interface SceneSpec {
  readonly camera: Viewpoint;
  readonly width: number;
  readonly height: number;
  readonly format: FrameRequest["format"];
  readonly quality: number;
  readonly rings: ReadonlyArray<Ring>;
  readonly background: { readonly top: string; readonly bottom: string };
  readonly ink: string;
  readonly cloth: string;
  readonly hair: string;
  readonly label: string;
}

const ANGLE_YAW: Record<ViewAngle, number> = {
  front: 0,
  threeQuarter: 35,
  left: 90,
  right: -90,
  back: 180,
  top: 0,
  bottom: 0,
};

const MOOD_BACKGROUND: Record<string, { top: string; bottom: string; ink: string }> = {
  nocturne: { top: "#2a333b", bottom: "#141a1f", ink: "#9fb4c2" },
  daylight: { top: "#d9dee0", bottom: "#aab3b8", ink: "#33424c" },
  sand: { top: "#cbbba3", bottom: "#8c7c66", ink: "#3c3226" },
  graphite: { top: "#3a3a3a", bottom: "#1c1c1c", ink: "#c3c3c3" },
  softbox: { top: "#e8e8e8", bottom: "#c4c4c4", ink: "#3d3d3d" },
};

const radius = (circumference: number) => circumference / 100 / (2 * Math.PI);

export const viewpointFor = (request: FrameRequest, height: number): Viewpoint => {
  if (request.camera !== undefined) {
    return {
      position: request.camera.position,
      target: request.camera.target,
      crop: request.crop ?? "full",
      side: "both",
      ...(request.camera.up !== undefined ? { up: request.camera.up } : {}),
    };
  }
  const named =
    request.view in NAMED_VIEWS ? NAMED_VIEWS[request.view as NamedView] : NAMED_VIEWS.front;
  const crop: Crop = request.crop ?? named.crop;
  const angle: ViewAngle = request.angle ?? named.view;
  const close = crop === "head" || crop === "eyes" || crop === "mouth";
  const targetY = close
    ? height * 0.93
    : crop === "torso"
      ? height * 0.7
      : crop === "feet"
        ? height * 0.06
        : height * 0.52;
  const distance = close ? 0.85 : crop === "feet" || crop === "torso" ? 1.4 : 3.9;
  const yaw = (ANGLE_YAW[angle] * Math.PI) / 180;
  const elevation = angle === "top" ? 2.2 : angle === "bottom" ? -0.6 : close ? 0.06 : 0.6;
  return {
    position: [Math.sin(yaw) * distance, targetY + elevation, Math.cos(yaw) * distance],
    target: [0, targetY, 0],
    crop,
    side: "both",
  };
};

export const sceneFor = (state: FakeState, request: FrameRequest, revision: number): SceneSpec => {
  const { fitted } = solve(state.targets);
  const value = (id: number) => fitted[id] ?? 0;
  const h = value(0) / 100;
  const ring = (
    y: number,
    circumference: number,
    depth = 0.72,
    x = 0,
    tone: Ring["tone"] = "body",
  ): Ring => ({
    center: [x, y * h, 0],
    rx: radius(circumference),
    rz: radius(circumference) * depth,
    tone,
  });
  const top = state.wardrobe.items.some((item) => item.visible && item.type === "top");
  const bottom = state.wardrobe.items.some((item) => item.visible && item.type === "bottom");
  const hipX = radius(value(11)) * 0.48;
  const rings: Array<Ring> = [];
  for (const side of [-1, 1]) {
    rings.push(ring(0.04, value(20) * 1.15, 1, side * hipX));
    rings.push(ring(0.1, value(20), 1, side * hipX));
    rings.push(ring(0.2, value(19) * 0.92, 1, side * hipX));
    rings.push(ring(0.28, value(19), 1, side * hipX));
    rings.push(ring(0.36, value(19) * 0.95, 1, side * hipX * 0.96));
    rings.push(ring(0.42, value(18) * 0.82, 1, side * hipX * 0.92, bottom ? "cloth" : "body"));
    rings.push(ring(0.47, value(18), 1, side * hipX * 0.9, bottom ? "cloth" : "body"));
  }
  rings.push(ring(0.52, value(11), 0.7, 0, bottom ? "cloth" : "body"));
  rings.push(ring(0.57, value(10), 0.7, 0, bottom ? "cloth" : "body"));
  rings.push(ring(0.62, value(9), 0.68, 0, top ? "cloth" : "body"));
  rings.push(ring(0.67, (value(9) + value(6)) / 2, 0.66, 0, top ? "cloth" : "body"));
  rings.push(ring(0.71, value(6), 0.64, 0, top ? "cloth" : "body"));
  rings.push(ring(0.75, value(5), 0.62, 0, top ? "cloth" : "body"));
  rings.push({
    center: [0, 0.81 * h, 0],
    rx: value(4) / 200,
    rz: radius(value(5)) * 0.42,
    tone: top ? "cloth" : "body",
  });
  rings.push(ring(0.85, value(12), 0.9));
  rings.push(ring(0.87, value(12), 0.9));
  const headY = 0.93 * h;
  const headR = 0.062 * h;
  for (let index = -3; index <= 3; index += 1) {
    const lat = (index / 4) * (Math.PI / 2);
    rings.push({
      center: [0, headY + Math.sin(lat) * headR * 1.15, 0],
      rx: Math.cos(lat) * headR * 0.86,
      rz: Math.cos(lat) * headR,
      tone: index >= 1 && state.look.hairStyle !== "none" ? "hair" : "body",
    });
  }
  const armLength = value(17) / 100;
  for (const side of [-1, 1]) {
    const shoulder: Vec3 = [(side * value(4)) / 200, 0.8 * h, 0];
    const angle = (20 * Math.PI) / 180;
    const along = (t: number): Vec3 => [
      shoulder[0] + side * Math.sin(angle) * armLength * t,
      shoulder[1] - Math.cos(angle) * armLength * t,
      0,
    ];
    const armRing = (t: number, circumference: number, tone: Ring["tone"] = "body"): Ring => ({
      center: along(t),
      rx: radius(circumference),
      rz: radius(circumference),
      tilt: side * angle,
      tone,
    });
    rings.push(armRing(0.08, value(14) * 1.05, top ? "cloth" : "body"));
    rings.push(armRing(0.3, value(14), top ? "cloth" : "body"));
    rings.push(armRing(0.5, value(15) * 1.05));
    rings.push(armRing(0.72, value(15)));
    rings.push(armRing(0.92, value(16)));
  }
  const mood = MOOD_BACKGROUND[state.look.light] ?? MOOD_BACKGROUND.nocturne;
  const background = request.background ?? state.look.backdrop;
  const cloth =
    state.wardrobe.items.find((item) => item.visible && item.type === "top")?.color ?? "#b98f6a";
  return {
    camera: viewpointFor(request, h),
    width: request.width,
    height: request.height,
    format: request.format,
    quality: request.quality,
    rings,
    background:
      background !== null && background !== undefined
        ? { top: background, bottom: background }
        : { top: mood?.top ?? "#2a333b", bottom: mood?.bottom ?? "#141a1f" },
    ink: mood?.ink ?? "#9fb4c2",
    cloth,
    hair: state.look.hairColor,
    label: `Synthetic preview, revision ${revision}`,
  };
};

type Vec = readonly [number, number, number];

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: Vec): Vec => {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

export const projector = (camera: Viewpoint, width: number, height: number) => {
  const forward = normalize(sub(camera.target, camera.position));
  const right = normalize(cross(forward, camera.up ?? [0, 1, 0]));
  const up = cross(right, forward);
  const focal = height / 2 / Math.tan((28 * Math.PI) / 360);
  return (point: Vec): readonly [number, number] | undefined => {
    const d = sub(point, camera.position);
    const z = dot(d, forward);
    if (z <= 0.05) return undefined;
    return [width / 2 + (focal * dot(d, right)) / z, height / 2 - (focal * dot(d, up)) / z];
  };
};

export const ringPoints = (ring: Ring, steps = 28): ReadonlyArray<Vec> =>
  Array.from({ length: steps + 1 }, (_, index) => {
    const t = (index / steps) * Math.PI * 2;
    const x = Math.cos(t) * ring.rx;
    const z = Math.sin(t) * ring.rz;
    const tilt = ring.tilt ?? 0;
    return [
      ring.center[0] + x * Math.cos(tilt),
      ring.center[1] + x * Math.sin(tilt),
      ring.center[2] + z,
    ];
  });

export const projectScene = (scene: SceneSpec) => {
  const project = projector(scene.camera, scene.width, scene.height);
  const polylines = scene.rings.map((ring) => ({
    tone: ring.tone,
    points: ringPoints(ring).flatMap((point) => {
      const projected = project(point);
      return projected === undefined ? [] : [projected];
    }),
  }));
  const floor = Array.from({ length: 9 }, (_, index) => {
    const offset = -1.2 + index * 0.3;
    return [
      [project([offset, 0, -1.2]), project([offset, 0, 1.2])],
      [project([-1.2, 0, offset]), project([1.2, 0, offset])],
    ];
  }).flat();
  return { polylines, floor };
};
