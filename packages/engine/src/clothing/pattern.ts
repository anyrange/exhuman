// Pattern coordinates are millimetres in the drafting plane (+y down). An
// outgoing edge owns its quadratic control, elastic and pinned-edge settings.
// Sewing references parametric spans, never indices in the simulation mesh.
export {meshPattern} from './pattern-mesh.ts'
export {updateAnchors, waistHeight} from './pattern-fit.ts'
import type {
  EdgeCut,
  Pattern,
  PatternElastic,
  PatternPanel,
  PatternPin,
  PatternPoint,
  PatternSeam,
  PlanePoint,
  SeamSpan,
} from '../types/patterns.ts'

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const num = (n: unknown, def = 0, a = -50000, b = 50000): number =>
  Number.isFinite(n) ? clamp(n as number, a, b) : def
const kinds = ['skirt', 'shirt', 'dress', 'custom']
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const lerp = (a: PlanePoint, b: PlanePoint, t: number): PlanePoint => ({x: mix(a.x, b.x, t), y: mix(a.y, b.y, t)})
const distance = (p: PlanePoint, q: PlanePoint) => Math.hypot(p.x - q.x, p.y - q.y)
const control = (p: PatternPoint): p is PatternPoint & {cx: number; cy: number} =>
  Number.isFinite(p.cx) && Number.isFinite(p.cy)
const validId = (id: unknown) =>
  typeof id === 'string' &&
  id.length &&
  id.length <= 80 &&
  !(id in Object.prototype) &&
  !['whole', 'prototype'].includes(id)
const point = (x: number, y: number, cx?: number | null, cy?: number): PatternPoint =>
  cx == null ? {x, y} : {x, y, cx, cy}
const elastic = (): PatternElastic => ({enabled: true, ratio: 0.95, strength: 0.7})

export function createPattern(kind = 'skirt'): Pattern {
  if (!kinds.includes(kind)) kind = 'skirt'
  const skirt = kind === 'skirt',
    custom = kind === 'custom',
    dress = kind === 'dress'
  const pattern: Pattern = {kind, panels: [], seams: [], pins: [], spacing: dress ? 34 : 30}
  for (const id of custom ? ['front'] : ['front', 'back']) {
    const front = id === 'front',
      x = 365,
      y = front ? 30 : dress ? 1055 : 660
    const p = (a: number, b: number, c?: number, d?: number) => point(x + a, y + b, c == null ? null : x + c, y + d!)
    const points = skirt
      ? [
          {...p(-180, 0), pin: true, elastic: elastic()},
          p(180, 0, 243, 74),
          p(250, 195),
          p(331, 488, 0, 524),
          p(-331, 488),
          p(-250, 195, -243, 74),
        ]
      : custom
        ? [{...p(-150, 0), pin: true}, p(150, 0), p(150, 320), p(-150, 320)]
        : [
            {...p(-142, 18), pin: true},
            p(-79, 0, 0, front ? 160 : 108),
            {...p(79, 0), pin: true},
            p(142, 18, 124, 147),
            p(225, 198, 215, 275),
            p(184, 363, 235, 430),
            ...(dress
              ? [p(254, 555), p(342, 905, 0, 938), p(-342, 905), p(-254, 555, -235, 430)]
              : [p(235, 519, 0, 543), p(-235, 519, -235, 430)]),
            p(-184, 363, -215, 275),
            p(-225, 198, -124, 147),
          ]
    pattern.panels.push({id, name: front ? 'Front' : 'Back', placement: id, grain: 0, points})
  }
  // Back stays in anatomical x, as seen through the front. Both contours
  // therefore use the same edge direction even though their normals oppose.
  if (!custom)
    for (const edge of skirt ? [1, 2, 4, 5] : dress ? [0, 2, 4, 5, 6, 8, 9, 10] : [0, 2, 4, 5, 7, 8]) {
      const span = (panel: string): SeamSpan => ({panel, edge, start: 0, end: 1})
      pattern.seams.push({a: span('front'), b: span('back')})
    }
  return pattern
}

export function sampleEdge(panel: Pick<PatternPanel, 'points'>, edge: number, t: number): PlanePoint {
  const points = panel.points,
    a = points[edge],
    b = points[(edge + 1) % points.length]
  if (!control(a)) return lerp(a, b, t)
  const s = 1 - t
  return {x: s * s * a.x + 2 * t * s * a.cx + t * t * b.x, y: s * s * a.y + 2 * t * s * a.cy + t * t * b.y}
}

export function edgeLength(panel: Pick<PatternPanel, 'points'>, edge: number, start = 0, end = 1): number {
  let p = sampleEdge(panel, edge, start),
    sum = 0
  const n = control(panel.points[edge]) ? 32 : 1
  for (let i = 1; i <= n; i++) {
    const q = sampleEdge(panel, edge, mix(start, end, i / n))
    sum += distance(p, q)
    p = q
  }
  return sum
}

export function outline(panel: Pick<PatternPanel, 'points'>, steps = 10): PlanePoint[] {
  const path: PlanePoint[] = []
  panel.points.forEach((p, i) => {
    const n = control(p) ? steps : 1
    for (let j = 0; j < n; j++) path.push(sampleEdge(panel, i, j / n))
  })
  return path
}
export function insidePanel(panel: Pick<PatternPanel, 'points'>, p: PlanePoint): boolean {
  const path = outline(panel)
  let inPanel = false
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i],
      b = path[j]
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) inPanel = !inPanel
  }
  return inPanel
}
// Millimetres from a point to the closest edge of the outline.
function outlineDistance(panel: Pick<PatternPanel, 'points'>, p: PlanePoint): number {
  const path = outline(panel)
  return Math.min(
    ...path.map((a, i) => {
      const b = path[(i + 1) % path.length],
        dx = b.x - a.x,
        dy = b.y - a.y
      return distance(p, lerp(a, b, clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)))
    }),
  )
}
const cross = (a: PlanePoint, b: PlanePoint, c: PlanePoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function crosses(a: PlanePoint, b: PlanePoint, c: PlanePoint, d: PlanePoint): boolean {
  if (
    Math.min(a.x, b.x) > Math.max(c.x, d.x) ||
    Math.min(c.x, d.x) > Math.max(a.x, b.x) ||
    Math.min(a.y, b.y) > Math.max(c.y, d.y) ||
    Math.min(c.y, d.y) > Math.max(a.y, b.y)
  )
    return false
  return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0
}
// any: validates untrusted input (saved files, imports, edits) field by field
export function validatePattern(pattern: any): true {
  const bad = (msg: string): never => {
    throw new Error(msg)
  }
  if (!Array.isArray(pattern?.panels) || !pattern.panels.length || pattern.panels.length > 64)
    bad('A pattern needs 1–64 panels.')
  const sizes = new Map<string, number>()
  for (const panel of pattern.panels) {
    if (!validId(panel?.id) || sizes.has(panel.id)) bad('Each panel needs its own unique ID.')
    const points = panel.points
    if (!Array.isArray(points) || points.length < 3 || points.length > 256) bad('Use 3–256 points per panel.')
    const valid = (n: number) => Number.isFinite(n) && Math.abs(n) <= 50000
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        q = points[(i + 1) % points.length]
      if (!valid(p?.x) || !valid(p?.y) || ((p.cx != null || p.cy != null) && (!valid(p.cx) || !valid(p.cy))))
        bad('Invalid pattern coordinates.')
      if (!q || distance(p, q) < 0.1) bad('Separate adjacent points by at least 0.1 mm.')
    }
    sizes.set(panel.id, points.length)
    const path = outline(panel),
      n = path.length
    let area = 0
    for (let i = 0; i < n; i++) {
      const a = path[i],
        b = path[(i + 1) % n]
      area += a.x * b.y - a.y * b.x
      for (let j = i + 2; j < n - (i === 0 ? 1 : 0); j++) {
        if (crosses(a, b, path[j], path[(j + 1) % n])) bad('Panel outline crosses itself.')
      }
    }
    if (Math.abs(area) < 2) bad('Panel area must be at least 1 mm².')
  }
  if (!Array.isArray(pattern.seams) || pattern.seams.length > 1024) bad('Invalid seam list.')
  for (const seam of pattern.seams) {
    for (const e of [seam?.a, seam?.b]) {
      if (
        !sizes.has(e?.panel) ||
        !Number.isInteger(e.edge) ||
        e.edge < 0 ||
        e.edge >= sizes.get(e.panel)! ||
        ![e.start ?? 0, e.end ?? 1].every(t => Number.isFinite(t) && t >= 0 && t <= 1) ||
        Math.abs((e.start ?? 0) - (e.end ?? 1)) < 1e-6
      )
        bad('Seam span is missing or empty.')
    }
  }
  if (
    !Array.isArray(pattern.pins) ||
    pattern.pins.length > 4096 ||
    pattern.pins.some((p: PatternPin) => !sizes.has(p?.panel) || !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    bad('Invalid pattern pin.')
  return true
}

// Explicit allowlist keeps transient triangulation buffers out of saves.
// any: normalizes untrusted input after validatePattern
export function normalizePattern(value: any, kind = 'skirt', strict = false): Pattern {
  try {
    validatePattern(value)
    // any: one untrusted panel, copied field by field below
    const panels = value.panels.map((p: any): PatternPanel => {
      const panel: PatternPanel = {
        id: p.id,
        name: String(p.name || p.id).slice(0, 96),
        placement: p.placement === 'back' ? 'back' : 'front',
        grain: num(p.grain, 0, -360, 360),
        points: p.points.map((q: PatternPoint) => {
          const v = point(q.x, q.y, q.cx, q.cy)
          if (q.pin) v.pin = true
          if (q.elastic)
            v.elastic = {
              enabled: !!q.elastic.enabled,
              ratio: num(q.elastic.ratio, 0.95, 0.1, 2),
              strength: num(q.elastic.strength, 0.7, 0, 1),
            }
          return v
        }),
      }
      for (const key of ['offsetX', 'offsetY', 'offsetZ', 'rotation'] as const)
        if (Number.isFinite(p[key])) panel[key] = num(p[key], 0, -5000, 5000)
      if (p.layout) panel.layout = {x: num(p.layout.x), y: num(p.layout.y)}
      return panel
    })
    const span = (e: SeamSpan): SeamSpan => ({panel: e.panel, edge: e.edge, start: e.start ?? 0, end: e.end ?? 1})
    const seams = value.seams.map((s: PatternSeam) => {
      const seam: PatternSeam = {a: span(s.a), b: span(s.b)}
      if (s.strength != null) seam.strength = num(s.strength, 1, 0, 1)
      if (s.tear != null) seam.tear = num(s.tear, 1.5, 1, 10)
      return seam
    })
    const pattern: Pattern = {
      kind: kinds.includes(value.kind) ? value.kind : kind,
      panels,
      seams,
      pins: value.pins.map((p: PatternPin) => ({panel: p.panel, x: num(p.x), y: num(p.y)})),
      spacing: num(value.spacing, 30, 5, 100),
    }
    if (pattern.kind === 'skirt' && value.block === 'knife') pattern.block = 'knife'
    if (pattern.kind === 'skirt' && value.pleats) {
      const p = value.pleats
      pattern.pleats = {
        count: 2 * Math.round(num(p.count, 16, 8, 32) / 2),
        depth: num(p.depth, 28, 3, 45),
        press: num(p.press, 85, 0, 100),
        stitch: num(p.stitch, 105, 0, 250),
        hem: num(p.hem, 22, 0, 60),
      }
    }
    return pattern
  } catch (error) {
    if (strict) throw error
    return createPattern(kind)
  }
}

export function mirrorPanel(panel: PatternPanel, id: string): PatternPanel {
  const copy = structuredClone(panel),
    xs = copy.points.map(p => p.x),
    axis = Math.min(...xs) + Math.max(...xs)
  copy.id = id
  copy.name = (copy.name || panel.id) + ' mirror'
  if (copy.layout) copy.layout.x = axis - copy.layout.x
  copy.grain = copy.grain ? -copy.grain : 0
  if (copy.offsetX) copy.offsetX = -copy.offsetX
  if (copy.rotation) copy.rotation = -copy.rotation
  for (const p of copy.points) {
    p.x = axis - p.x
    if (control(p)) p.cx = axis - p.cx
  }
  return copy
}

function getPanel(pattern: Pattern, id: string): PatternPanel {
  const panel = pattern.panels.find(p => p.id === id)
  if (!panel) throw new Error('Unknown panel.')
  return panel
}

// Split a directed seam into as many directed seam pairs as the edit requires;
// the opposite edge keeps its original arc, including reversed sewing.
function outOfSpan({start = 0, end = 1}: SeamSpan, t: number): boolean {
  return t <= Math.min(start, end) || t >= Math.max(start, end)
}
function splitSeams(pattern: Pattern, id: string, edge: number, t: number): void {
  const all: PatternSeam[] = []
  for (const seam of pattern.seams) {
    const cuts = new Set([0, 1])
    for (const s of [seam.a, seam.b])
      if (s.panel === id && s.edge === edge && !outOfSpan(s, t))
        cuts.add((t - (s.start ?? 0)) / ((s.end ?? 1) - (s.start ?? 0)))
    const times = [...cuts].sort((a, b) => a - b)
    const span = (s: SeamSpan, l: number, r: number): SeamSpan => {
      const start = mix(s.start ?? 0, s.end ?? 1, l),
        end = mix(s.start ?? 0, s.end ?? 1, r)
      const e = {...s, start, end}
      if (s.panel !== id || s.edge < edge) return e
      if (s.edge > edge) return {...e, edge: s.edge + 1}
      const first = (start + end) * 0.5 < t,
        remap = (v: number) => clamp(first ? v / t : (v - t) / (1 - t), 0, 1)
      return {...e, edge: edge + Number(!first), start: remap(start), end: remap(end)}
    }
    for (let i = 1; i < times.length; i++) {
      const l = times[i - 1],
        r = times[i]
      if (r - l > 1e-7) all.push({...seam, a: span(seam.a, l, r), b: span(seam.b, l, r)})
    }
  }
  pattern.seams = all
}

export function splitEdge(pattern: Pattern, panelId: string, edge: number, t = 0.5): number {
  const panel = getPanel(pattern, panelId),
    points = panel.points
  if (!(t > 0 && t < 1 && points[edge])) throw new Error('Split inside an existing edge.')
  const a = points[edge],
    b = points[(edge + 1) % points.length],
    p: PatternPoint = {...structuredClone(a), ...sampleEdge(panel, edge, t)}
  if (distance(a, p) < 0.1 || distance(p, b) < 0.1) throw new Error('Too close to an existing point.')
  if (control(a)) {
    p.cx = mix(a.cx, b.x, t)
    p.cy = mix(a.cy, b.y, t)
    a.cx = mix(a.x, a.cx, t)
    a.cy = mix(a.y, a.cy, t)
  }
  points.splice(edge + 1, 0, p)
  splitSeams(pattern, panelId, edge, t)
  return edge + 1
}

export function removePoint(pattern: Pattern, panelId: string, index: number): void {
  const panel = getPanel(pattern, panelId),
    points = panel.points
  if (!points[index] || points.length <= 3) throw new Error('Keep at least three points.')
  const prev = (index + points.length - 1) % points.length
  const a = edgeLength(panel, prev),
    b = edgeLength(panel, index),
    split = a / (a + b)
  delete points[prev].cx
  delete points[prev].cy
  for (const seam of pattern.seams)
    for (const s of [seam.a, seam.b]) {
      if (s.panel !== panelId) continue
      if (s.edge === prev || s.edge === index) {
        const t = s.edge === prev ? 0 : split,
          r = s.edge === prev ? split : 1
        s.start = mix(t, r, s.start ?? 0)
        s.end = mix(t, r, s.end ?? 1)
        s.edge = prev
      }
      if (s.edge > index) s.edge--
    }
  points.splice(index, 1)
}

export function cutPanel(pattern: Pattern, panelId: string, a: EdgeCut, b: EdgeCut): string {
  if (a.edge === b.edge) throw new Error('Choose two different edges for the cut.')
  const draft = structuredClone(pattern),
    panel = getPanel(draft, panelId)
  const cuts = [a, b]
    .sort((u, v) => v.edge - u.edge)
    .map(({edge, t}) => {
      const i = t <= 1e-6 ? edge : t >= 1 - 1e-6 ? (edge + 1) % panel.points.length : splitEdge(draft, panelId, edge, t)
      return panel.points[i]
    })
  const all = panel.points,
    [i, j] = cuts.map(p => all.indexOf(p)).sort((u, v) => u - v)
  if (j - i < 2 || all.length - j + i < 2) throw new Error('Cut across the inside of the panel.')
  const midpoint = lerp(all[i], all[j], 0.5)
  if (!insidePanel(panel, midpoint)) throw new Error('The cut must stay inside the panel.')
  let n = 2
  while (draft.panels.some(p => p.id === panelId + '-' + n)) n++
  const other: PatternPanel = {...panel, id: panelId + '-' + n, name: panel.name + ' ' + n}
  // Retain the original arrangement frame on both pieces.
  const center = {
    x: (Math.min(...all.map(p => p.x)) + Math.max(...all.map(p => p.x))) / 2,
    y: Math.min(...all.map(p => p.y)),
  }
  panel.layout = other.layout = panel.layout || center
  panel.points = [...all.slice(i, j), point(all[j].x, all[j].y)]
  other.points = [...all.slice(j), ...all.slice(0, i), point(all[i].x, all[i].y)]
  draft.panels.push(other)
  for (const s of draft.seams)
    for (const span of [s.a, s.b]) {
      if (span.panel !== panelId) continue
      if (span.edge >= i && span.edge < j) span.edge -= i
      else {
        span.panel = other.id
        span.edge = (span.edge + all.length - j) % all.length
      }
    }
  // insidePanel() excludes pins on some edges and corners. Keep those with
  // the piece whose outline they touch.
  for (const pin of draft.pins)
    if (
      pin.panel === panelId &&
      !insidePanel(panel, pin) &&
      outlineDistance(other, pin) < outlineDistance(panel, pin) + 1e-6
    )
      pin.panel = other.id
  validatePattern(draft)
  Object.assign(pattern, draft)
  return other.id
}
