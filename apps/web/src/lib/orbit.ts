// Orbit-camera math for the viewport. The daemon renders with an explicit
// camera {position, target}; the UI keeps an orbit (target + yaw/pitch/distance)
// and converts. Y is up, the character faces +Z, units are metres.
import type {Camera} from '../api/types.ts'

export interface Orbit {
  target: [number, number, number]
  yaw: number
  pitch: number
  distance: number
}

export const LIMITS = {minDistance: 0.25, maxDistance: 25, maxPitch: (85 * Math.PI) / 180}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function fromCamera(camera: Camera): Orbit {
  const [px, py, pz] = camera.position
  const [tx, ty, tz] = camera.target
  const ox = px - tx,
    oy = py - ty,
    oz = pz - tz
  const distance = Math.hypot(ox, oy, oz) || 1
  return {target: [tx, ty, tz], yaw: Math.atan2(ox, oz), pitch: Math.asin(clamp(oy / distance, -1, 1)), distance}
}

export function toCamera(orbit: Orbit): Camera {
  const {
    target: [tx, ty, tz],
    yaw,
    pitch,
    distance,
  } = orbit
  const c = Math.cos(pitch)
  return {
    position: [tx + distance * c * Math.sin(yaw), ty + distance * Math.sin(pitch), tz + distance * c * Math.cos(yaw)],
    target: [tx, ty, tz],
  }
}

/** Drag by (dx, dy) pixels: horizontal turns around the character, vertical tilts. */
export function rotate(orbit: Orbit, dx: number, dy: number, radiansPerPixel = 0.008): Orbit {
  return {
    ...orbit,
    yaw: orbit.yaw - dx * radiansPerPixel,
    pitch: clamp(orbit.pitch + dy * radiansPerPixel, -LIMITS.maxPitch, LIMITS.maxPitch),
  }
}

/** factor > 1 moves away, < 1 moves closer. */
export function zoom(orbit: Orbit, factor: number): Orbit {
  return {...orbit, distance: clamp(orbit.distance * factor, LIMITS.minDistance, LIMITS.maxDistance)}
}

/**
 * Move the target in the camera plane so the image follows the pointer.
 * `pixelsToMetres` is the world size of one pixel at the target distance.
 */
export function pan(orbit: Orbit, dx: number, dy: number, pixelsToMetres: number): Orbit {
  const {yaw, pitch} = orbit
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const up = [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)]
  const sx = -dx * pixelsToMetres,
    sy = dy * pixelsToMetres
  const [tx, ty, tz] = orbit.target
  return {
    ...orbit,
    target: [tx + right[0]! * sx + up[0]! * sy, ty + right[1]! * sx + up[1]! * sy, tz + right[2]! * sx + up[2]! * sy],
  }
}

/** World metres per screen pixel at the target, for a vertical field of view. */
export function metresPerPixel(orbit: Orbit, viewportHeight: number, fovDegrees = 20): number {
  return (2 * orbit.distance * Math.tan((fovDegrees * Math.PI) / 360)) / Math.max(1, viewportHeight)
}
