import * as T from 'three'
import {clamp} from '../math/mesh.ts'
import {footwear} from './floor.ts'
import type {CropId, FocusAngle, Side, Stage, ViewId} from '../types/stage.ts'
import type {Vec3, Viewpoint} from '../types/state.ts'
import type {ViewpointInput} from '../types/B11.ts'

const positions: Record<string, number[]> = {
  front: [0, 0],
  threeQuarter: [0.65, 0.072],
  left: [Math.PI * 0.5, 0],
  back: [Math.PI, 0],
  right: [-Math.PI * 0.5, 0],
  top: [0, Math.PI / 2],
  bottom: [0, -Math.PI / 2],
}
export const views = {
  front: 'Front',
  threeQuarter: 'Three-quarter',
  left: 'Left',
  right: 'Right',
  back: 'Back',
  top: 'Top',
  bottom: 'Bottom',
}
export const crops = {
  full: 'Full body',
  far: 'Far',
  head: 'Head',
  eyes: 'Eyes',
  mouth: 'Mouth',
  torso: 'Torso',
  hips: 'Hips',
  handPair: 'Both hands',
  hands: 'Hand',
  legs: 'Legs',
  feet: 'Feet',
}
export function readViewpoint(view: ViewpointInput | null | undefined): Viewpoint | null {
  const point = (a: unknown): a is Vec3 =>
    Array.isArray(a) && a.length === 3 && [0, 1, 2].every(i => Number.isFinite(a[i]) && Math.abs(a[i]) < 10000)
  if (!point(view?.position) || !point(view?.target)) return null
  const {position, target, crop, side, up, depth, gate} = view!
  const axis = new T.Vector3().fromArray(position!).sub(new T.Vector3().fromArray(target!))
  if (axis.length() < 1e-5) return null
  const saved: Viewpoint = {
    position: [...position!],
    target: [...target!],
    crop: Object.hasOwn(crops, crop!) ? crop! : 'full',
    side: ['left', 'both', 'right'].includes(side!) ? side! : 'both',
  }
  if (point(up)) {
    const vertical = new T.Vector3().fromArray(up)
    // A zero or parallel up vector cannot determine the camera's roll.
    if (
      vertical.length() > 1e-5 &&
      Math.abs(vertical.normalize().dot(axis.normalize())) < 0.99999999 &&
      !vertical.equals(T.Object3D.DEFAULT_UP)
    )
      saved.up = vertical.toArray()
  }
  // Preserve a distance behind the pivot in metres, independent of zoom.
  if (Number.isFinite(depth) && depth! > 0 && depth! <= 1000) {
    saved.depth = depth
    if (Number.isFinite(gate) && gate! >= 0.001 && gate! <= 1000) saved.gate = gate
  }
  return saved
}
export function cameraTools(stage: Omit<Stage, 'camera'> & {readonly camera: T.PerspectiveCamera}, host: HTMLElement) {
  const {orbit, render} = stage
  const v = new T.Vector3(),
    dir = new T.Vector3()
  const goal = new T.Vector3(),
    from = new T.Vector3()
  let token = 0,
    raf = 0,
    spin = false
  function move(target: T.Vector3, distance: number, azimuth: number, elevation: number, animated = true): void {
    stop()
    const d0 = orbit.getDistance()
    const s0 = orbit.getAzimuthalAngle(),
      p0 = orbit.getPolarAngle()
    const da = Math.atan2(Math.sin(azimuth - s0), Math.cos(azimuth - s0))
    const dp = Math.PI / 2 - elevation - p0
    goal.copy(target)
    from.copy(orbit.target)
    const begin = performance.now(),
      id = ++token
    function tick(t: number): void {
      if (token !== id) return
      const u = animated && !matchMedia('(prefers-reduced-motion: reduce)').matches ? clamp((t - begin) / 345, 0, 1) : 1
      const r = u * u * (3 - 2 * u)
      orbit.target.lerpVectors(from, goal, r)
      dir.setFromSphericalCoords(d0 * Math.pow(distance / d0, r), p0 + dp * r, s0 + da * r)
      stage.camera.position.copy(orbit.target).add(dir)
      orbit.update()
      render()
      if (u < 1) raf = requestAnimationFrame(tick)
    }
    tick(begin)
  }
  function stop() {
    token++
    cancelAnimationFrame(raf)
    spin = false
  }
  function save(crop: CropId, side: Side): Viewpoint {
    const {position, up} = stage.camera
    const view: Viewpoint = {position: position.toArray(), target: orbit.target.toArray(), crop, side}
    if (!up.equals(T.Object3D.DEFAULT_UP)) view.up = up.toArray()
    if (stage.cropDepth > 0) {
      view.depth = stage.cropDepth
      if (stage.cropGate > 0) view.gate = stage.cropGate
    }
    return view
  }
  function restore(input: unknown): void {
    const view = readViewpoint(input as ViewpointInput | null | undefined)
    if (!view) return
    stop()
    orbit.target.fromArray(view.target)
    stage.camera.position.fromArray(view.position)
    if (view.up) stage.camera.up.fromArray(view.up)
    else stage.camera.up.copy(T.Object3D.DEFAULT_UP)
    stage.setCropDepth(view.depth ?? 0, view.gate)
    orbit.update()
    render()
  }
  // Orbit, pan and zoom keep a close-up intact. Choosing another camera
  // composition levels the horizon and restores the lens's full range.
  function level() {
    stage.camera.up.copy(T.Object3D.DEFAULT_UP)
    if (stage.cropDepth) stage.setCropDepth(0)
  }
  function focus(crop: CropId = 'full', angle: FocusAngle = null, animated = true, side: Side = 'both'): void {
    const m = stage.model,
      body = stage.figure.body
    if (!m) return
    level()
    const box = stage.figure.geometry.boundingBox!,
      h = box.max.y
    const width = box.max.x - box.min.x
    const pad = stage.padding()
    let size = Math.max(h / pad, (width * 1.21) / stage.camera.aspect)
    v.set((box.max.x + box.min.x) * 0.32, h * (host.clientWidth < 540 ? 0.477 : 0.482), 0)
    const joint = (name: string) => body.jointNames.indexOf(name)
    function target(name: string, alt: string, y = 0): void {
      const i = joint(body.engine === 'epic' ? name : alt)
      if (i >= 0) v.fromArray(m!.joints, 3 * i)
      v.y += y
    }
    if (crop === 'far') {
      const span = box.getSize(dir),
        radius = span.length() * 0.5
      size = Math.max(h + 0.5 * radius, (width + 0.5 * radius) / stage.camera.aspect) / pad
    } else if (crop === 'mouth' && body.engine === 'epic') {
      v.setScalar(0)
      for (const id of [2909, 2879]) v.add(dir.fromArray(m.positions, id * 3))
      v.multiplyScalar(0.5)
      v.x = 0
      v.z += 0.003
      size = Math.max(0.077, 0.116 / stage.camera.aspect)
    } else if (crop === 'eyes' && body.engine === 'epic') {
      const ids = side === 'left' ? [4009, 3896] : side === 'right' ? [938, 825] : [4009, 3896, 938, 825]
      v.setScalar(0)
      for (const id of ids) v.add(dir.fromArray(m.positions, id * 3))
      v.multiplyScalar(1 / ids.length)
      v.z += 0.005
      size =
        side === 'both' ? Math.max(0.066, 0.118 / stage.camera.aspect) : Math.max(0.035, 0.045 / stage.camera.aspect)
    } else if (crop === 'head' || crop === 'eyes' || crop === 'mouth') {
      target('head', 'c_head', 0.052)
      v.z += 0.024
      size = Math.max(0.38, 0.3 / stage.camera.aspect)
      if (stage.figure.studio?.root.visible) {
        size = Math.max(0.51, 0.37 / stage.camera.aspect)
        v.y -= 0.053
        if (stage.look?.groom?.cut === 'cascade') {
          size = Math.max(0.65, 0.43 / stage.camera.aspect)
          v.y -= 0.07
        }
      }
    } else if (crop === 'torso') {
      target('spine_04', 'c_spine2')
      size = Math.max(0.82, 0.69 / stage.camera.aspect)
    } else if (crop === 'hips') {
      target('pelvis', 'c_root', -0.018)
      size = Math.max(0.61, 0.48 / stage.camera.aspect)
    } else if (crop === 'legs') {
      target('thigh_l', 'l_upleg')
      v.x = 0
      v.y *= 0.438
      size = Math.max(v.y * 2.47, 0.68 / stage.camera.aspect)
    } else if (crop === 'feet' || crop === 'hands' || crop === 'handPair') {
      const feet = crop === 'feet',
        right = side === 'right',
        includeBoth = (side === 'both' && feet) || crop === 'handPair'
      const names = feet
        ? /^(foot|ball|bigtoe|indextoe|middletoe|ringtoe|littletoe)(_|$)/
        : /^(hand|thumb|index|middle|ring|pinky)(_|$)/
      const area = new T.Box3(),
        p = new T.Vector3()
      for (const [i, k] of body.jointNames.entries()) {
        if (names.test(k) && (includeBoth || k.endsWith(right ? '_r' : '_l')))
          area.expandByPoint(p.fromArray(m.joints, 3 * i))
      }
      if (!area.isEmpty()) {
        area.getCenter(v)
        const span = area.getSize(p)
        const reach = Math.max(Math.hypot(span.x, span.z) + 0.1, span.y + 0.1)
        size = Math.max(feet ? 0.32 : 0.28, reach * (feet ? 1.08 : 1.1)) / Math.min(1, stage.camera.aspect)
        if (crop === 'handPair') size = Math.max(span.y + 0.18, ((span.x + 0.16) * 1.1) / stage.camera.aspect)
        if (feet) {
          const shoes = footwear(stage.figure.group, m.preview)
          if (!shoes.length) v.y += 0.015
          else {
            // The foot joints exclude both the sole and the boot shaft.
            // Use the nearest ankle so single-foot crops still work in a pose.
            const ankle = (s: string) => new T.Vector3().fromArray(m.joints, joint('foot_' + s) * 3)
            const here = ankle(right ? 'r' : 'l'),
              other = ankle(right ? 'l' : 'r')
            for (const shoe of shoes) {
              const a = shoe.attributes.position
              for (let i = 0; i < a.count; i++) {
                p.fromBufferAttribute(a, i)
                if (includeBoth || p.distanceToSquared(here) <= p.distanceToSquared(other)) area.expandByPoint(p)
              }
            }
            area.getCenter(v)
            size = Math.max(size, (area.getSize(p).length() * 1.08) / Math.min(1, stage.camera.aspect))
          }
        }
      } else if (feet) {
        target('foot_l', right ? 'r_foot' : 'l_foot', 0.022)
        v.z += 0.065
        size = Math.max(0.36, 0.57 / stage.camera.aspect)
      } else {
        target('hand_l', right ? 'r_wrist' : 'l_wrist', -0.058)
        size = Math.max(0.38, 0.34 / stage.camera.aspect)
      }
    }
    if (crop !== 'full') {
      v.add(stage.figure.group.position)
      size *= Math.max(1, 0.8 / pad)
    }
    const distance = size / (2 * Math.tan((stage.camera.fov * Math.PI) / 360))
    if (angle === 'surface' && body.engine === 'epic' && crop === 'hands') {
      // Use the current metacarpal plane. A static front camera collapses
      // most of the fingers onto each other in the relaxed and studio poses.
      const sign = side === 'right' ? -1 : 1
      const at = (name: string) => new T.Vector3().fromArray(m.joints, joint(name + (sign > 0 ? '_l' : '_r')) * 3)
      const normal = at('index_01')
        .sub(at('pinky_01'))
        .cross(at('middle_01').sub(at('hand')))
        .normalize()
        .multiplyScalar(sign)
      if (normal.lengthSq() > 0.9) {
        return move(v, distance, Math.atan2(normal.x, normal.z), Math.asin(clamp(normal.y, -0.998, 0.998)), animated)
      }
    }
    if (crop === 'feet' && body.engine === 'epic' && ['dorsal', 'toes', 'profile'].includes(angle!)) {
      // Use the foot's own heading even for a turned-out stance. Leave
      // room for the complete lift when switching views mid-gesture.
      const sign = side === 'right' ? -1 : 1,
        suffix = sign > 0 ? '_l' : '_r'
      const at = (name: string) => new T.Vector3().fromArray(m.joints, 3 * joint(name + suffix))
      const ankle = at('foot'),
        ball = at('ball'),
        axis = ball.clone().sub(ankle)
      const [along, yaw, pitch, span] =
        angle === 'dorsal'
          ? [0.76, -0.1, 1.03, 0.31]
          : angle === 'toes'
            ? [1.03, -0.34, 0.62, 0.25]
            : [0.92, 1.04, 0.23, 0.32]
      v.copy(ankle).lerp(ball, along).add(stage.figure.group.position)
      v.y += 0.014
      const height = (span * clamp(axis.length() / 0.145, 0.83, 1.22)) / Math.min(1, stage.camera.aspect / 0.78)
      return move(
        v,
        height / (2 * Math.tan((stage.camera.fov * Math.PI) / 360)),
        Math.atan2(axis.x, axis.z) + sign * yaw,
        pitch,
        animated,
      )
    }
    if (angle === 'surface' && body.engine === 'epic' && crop === 'feet') {
      const sign = side === 'right' ? -1 : 1,
        suffix = sign > 0 ? '_l' : '_r'
      const forward = dir
        .fromArray(m.joints, joint('ball' + suffix) * 3)
        .sub(new T.Vector3().fromArray(m.joints, joint('foot' + suffix) * 3))
      return move(v, distance, side === 'both' ? 0 : Math.atan2(forward.x, forward.z), 0.97, animated)
    }
    const [yaw, pitch] = positions[angle!] || [orbit.getAzimuthalAngle(), Math.PI / 2 - orbit.getPolarAngle()]
    const lateral = (crop === 'feet' || crop === 'hands') && side === 'right' ? -1 : 1
    move(v, distance, lateral * yaw, crop === 'feet' ? Math.max(pitch, 0.41) : pitch, animated)
  }
  function detail(points: Vec3[] | null | undefined): void {
    if (!points?.length) return
    level()
    const box = new T.Box3().setFromPoints(points.map(p => new T.Vector3().fromArray(p)))
    box.getCenter(v).add(stage.figure.group.position)
    const size = Math.max(0.075, box.getSize(dir).length() * 1.6) / Math.min(1, stage.camera.aspect)
    const distance = size / (2 * Math.tan((stage.camera.fov * Math.PI) / 360))
    move(v, distance, orbit.getAzimuthalAngle(), Math.PI / 2 - orbit.getPolarAngle())
  }
  function orient(id: ViewId, animated = true): void {
    if (!Object.hasOwn(positions, id)) return
    level()
    const [yaw, pitch] = positions[id]
    move(orbit.target, orbit.getDistance(), yaw, pitch, animated)
  }
  function pan(dx: number, dy: number): void {
    stop()
    const scale = (2 * orbit.getDistance() * Math.tan((stage.camera.fov * Math.PI) / 360)) / host.clientHeight
    dir.set(-dx, dy, 0).applyQuaternion(stage.camera.quaternion).multiplyScalar(scale)
    orbit.target.add(dir)
    stage.camera.position.add(dir)
    orbit.update()
  }
  function rotate(dx: number, dy: number): void {
    const scale = 0.009
    const pitch = clamp(Math.PI / 2 - orbit.getPolarAngle() + dy * scale, -Math.PI / 2, Math.PI / 2)
    move(orbit.target, orbit.getDistance(), orbit.getAzimuthalAngle() - dx * scale, pitch, false)
  }
  function zoom(factor: number, animated = true): void {
    move(
      orbit.target,
      clamp(orbit.getDistance() / factor, orbit.minDistance, orbit.maxDistance),
      orbit.getAzimuthalAngle(),
      Math.PI / 2 - orbit.getPolarAngle(),
      animated,
    )
  }
  function turntable(): boolean {
    if (spin) {
      stop()
      return false
    }
    stop()
    spin = true
    let last = performance.now()
    function step(t: number): void {
      if (!spin) return
      const dt = Math.min(0.06, (t - last) * 0.001)
      last = t
      dir.copy(stage.camera.position).sub(orbit.target)
      dir.applyAxisAngle(T.Object3D.DEFAULT_UP, dt * 0.53)
      stage.camera.position.copy(orbit.target).add(dir)
      orbit.update()
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return true
  }
  function name(): string {
    if (stage.cropDepth || !stage.camera.up.equals(T.Object3D.DEFAULT_UP)) return 'Custom'
    const az = orbit.getAzimuthalAngle(),
      el = Math.PI / 2 - orbit.getPolarAngle()
    for (const [k, [a, e]] of Object.entries(positions)) {
      if (Math.abs(Math.atan2(Math.sin(a - az), Math.cos(a - az))) < 0.024 && Math.abs(e - el) < 0.09)
        return views[k as ViewId]
    }
    return 'Custom'
  }
  const onStart = () => {
    stop()
    stage.onInteraction?.()
  }
  orbit.addEventListener('start', onStart)
  return {
    focus,
    detail,
    orient,
    rotate,
    pan,
    zoom,
    stop,
    name,
    turntable,
    save,
    restore,
    get spin() {
      return spin
    },
    dispose() {
      stop()
      orbit.removeEventListener('start', onStart)
    },
  }
}
