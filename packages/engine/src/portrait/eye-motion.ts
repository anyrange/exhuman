import {random, sat, smooth, lerp} from './surface.ts'
import type {EyeFrame, EyePointer, EyeSample} from '../types/portrait.ts'

// A shared clock for the pair. Targets are offsets in the native signed
// look channels. A separate blink stream keeps decisions about where to
// look independent of blink timing. Time is in seconds of visible preview.
export function eyeMotion(seed: number = 1): (dt: number, pointer?: EyePointer | null) => EyeFrame {
  const aim = random(seed),
    lids = random(seed ^ 0xa45ce7)
  const phase = aim() * 6.28
  let t = 0,
    glance = 0.52,
    nextMicro = 0.26,
    lookAway = false,
    blinkAt = 1.7 + lids() * 0.65
  let x = 0,
    y = 0,
    fromX = 0,
    fromY = 0,
    toX = 0,
    toY = 0,
    start = 0,
    duration = 0.09
  let microX = 0,
    microY = 0,
    amplitude = 1,
    speed = 1,
    repeat = false,
    blinkEnd = 0
  let cursor = false
  const frame = {x: 0, y: 0, blink: 0, squeeze: 0, pupil: 0}
  function shift(u: number, v: number): void {
    fromX = x
    fromY = y
    toX = u
    toY = v
    start = t
    duration = 0.061 + 0.123 * Math.sqrt(Math.hypot(u - x, v - y))
  }
  return function step(dt: number, pointer?: EyePointer | null): EyeFrame {
    t += dt
    if (pointer) {
      if (!cursor || (Math.hypot(toX - pointer.x, toY - pointer.y) > 0.07 && t > start + duration + 0.04)) {
        shift(pointer.x, pointer.y)
      } else if (t > start + duration) {
        const k = 1 - Math.exp(-dt * 14)
        toX = lerp(toX, pointer.x, k)
        toY = lerp(toY, pointer.y, k)
      }
      cursor = true
    } else if (cursor || t >= glance) {
      // A short glance is generally followed by a longer fixation near
      // the authored direction. Occasionally inspect a second point.
      lookAway = !cursor && (!lookAway || aim() < 0.18)
      cursor = false
      if (lookAway) {
        shift((aim() < 0.5 ? -1 : 1) * (0.135 + aim() * 0.245), aim() * 0.3 - 0.19)
        glance = t + 0.48 + 0.79 * aim()
      } else {
        shift((aim() - 0.5) * 0.058, (aim() - 0.5) * 0.042)
        glance = t + 1.08 + 1.85 * aim()
      }
    }
    const a = smooth(start, start + duration, t)
    x = lerp(fromX, toX, a)
    y = lerp(fromY, toY, a)
    if (t >= nextMicro) {
      microX = (aim() - 0.5) * 0.031
      microY = (aim() - 0.5) * 0.024
      nextMicro = t + 0.27 + aim() * 0.76
    }
    const attenuation = Math.exp(-dt * 2.6)
    microX *= attenuation
    microY *= attenuation
    if (t >= blinkAt) {
      const double = !repeat && lids() < 0.11
      speed = 0.88 + 0.25 * lids()
      amplitude = blinkEnd > 0 && !repeat && lids() < 0.13 ? 0.56 + 0.24 * lids() : 1
      blinkEnd = blinkAt + 0.39 * speed
      blinkAt = blinkEnd + (double ? 0.105 + 0.12 * lids() : 1.63 + 2.42 * lids() + 2.13 * lids())
      repeat = double
    }
    const phaseTime = (t - blinkEnd) / speed + 0.39
    // On slow frames a single tick can cross the entire contact interval.
    const b = phaseTime > 0.131 && phaseTime - dt / speed < 0.098 ? 0.131 : phaseTime
    // Fast downstroke, brief contact, then a slower release with a tail.
    frame.blink =
      amplitude * smooth(0, 0.098, b) * sat(1 - 0.91 * smooth(0.131, 0.302, b) - 0.09 * smooth(0.215, 0.39, b))
    // The lower lid and cheek gather slightly later and relax more slowly.
    frame.squeeze = amplitude * smooth(0.022, 0.124, b) * (1 - smooth(0.15, 0.39, b))
    frame.x = x + microX + 0.0037 * Math.sin(t * 3.2 + phase) + 0.0022 * Math.sin(6.7 * t)
    frame.y = y + microY + 0.0031 * Math.sin(t * 4.7) + 0.002 * Math.cos(t * 2.3 + phase)
    frame.pupil = 0.011 * Math.sin(2.35 * t + phase) + 0.005 * Math.sin(4.85 * t) + 0.008 * sat(Math.abs(x) * 3)
    return frame
  }
}

// Offset the authored raw controls. This preserves custom left/right
// convergence and asymmetric lids even when an imported face uses raw poses.
export function eyeChannels(names: string[], base: Float32Array): (sample: EyeSample) => Float32Array {
  const out = base.slice()
  const ids = ['L', 'R'].map(side =>
    [
      'LookLeft',
      'LookRight',
      'LookDown',
      'LookUp',
      'Blink',
      'Widen',
      'Relax',
      'LowerLidUp',
      'CheekRaise',
      'SquintInner',
      'UpperLidUp',
      'LowerLidDown',
    ].map(name => names.indexOf('eye' + name + side)),
  )
  function steer(lo: number, hi: number, delta: number): void {
    const v = base[hi] - base[lo] + delta
    out[lo] = sat(-v)
    out[hi] = sat(v)
  }
  return ({x, y, blink, squeeze = 0}) => {
    for (const [left, right, down, up, close, wide, relax, lift, cheek, squint, upper, lower] of ids) {
      const open = 1 - base[close]
      steer(left, right, x * open)
      steer(down, up, (y - 0.055 * blink) * open)
      out[close] = base[close] + open * blink
      const effort = open * squeeze
      out[cheek] = lerp(base[cheek], 1, 0.12 * effort)
      out[squint] = lerp(base[squint], 1, 0.09 * effort)
      // Hand off to the rig's contact pose at full closure.
      for (const id of [wide, relax, upper, lower]) out[id] = base[id] * (1 - blink)
      out[lift] = lerp(base[lift], 1, 0.16 * effort) * (1 - blink)
    }
    return out
  }
}
