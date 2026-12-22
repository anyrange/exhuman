import {fromScalp, earColliders} from './scalp-field.ts'
import {fromContact} from './contact.ts'
import {simulate, shakeForce, dt} from './dynamics.ts'
import {angularVisibility, viewAxes} from './strand-visibility.ts'
import {projectStrands, reduceStrands, portraitSpans, includeView, movingSpans} from './strand-reduction.ts'
import {spanBudget} from './strand-budget.ts'
import type {
  PortraitView,
  SpanPlan,
  StrandPreviewInput,
  StrandPreviewKind,
  StrandPreviewMessage,
  StrandPreviewSource,
} from '../types/strands.ts'

let input: StrandPreviewInput,
  poses: Float32Array[] | undefined,
  view: PortraitView | null | undefined,
  orbitWeights: Float32Array | undefined,
  grid: StrandPreviewSource['grid']

function orbit(scale: number, budget = spanBudget(scale, true)): SpanPlan | null {
  // Keep one weight per sample. The other seven channels can be recovered
  // from the guide textures when a zoom actually crosses the tolerance.
  const samples = projectStrands(input, viewAxes([0, 0, 1]))
  orbitWeights ??= angularVisibility(samples, grid!, input.skin)
  return reduceStrands(samples, orbitWeights, budget, {spatial: true, threshold: 0.06, bias: 0.8})
}

// Body vertices are in actor space. Transform the private worker copy once
// using the rest fit, never the current playhead's head or garment motion.
function prepare(source: StrandPreviewSource, scale: number): SpanPlan | null {
  input = source
  grid = source.grid
  input.grid = null
  input.rest = {}
  poses = view = orbitWeights = undefined
  const {positions: p, inverse: e} = input.body
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      y = p[i + 1],
      z = p[i + 2]
    for (let j = 0; j < 3; j++) p[i + j] = x * e[j] + y * e[4 + j] + z * e[8 + j] + e[12 + j]
  }
  input.skin = fromScalp(input.scalp)
  input.surface = fromContact(input.contact)
  return orbit(scale)
}

// Predict two exposed poses once per fitted groom. This private simulation
// never changes a live guide, a motion cache or the user's playback state.
function swing(): Float32Array[] {
  const solver = simulate(input.styled, input.physics, earColliders, input.skin, input.surface)
  const list: Float32Array[] = []
  let time = 0
  for (const end of [0.7, 0.95]) {
    while (time < end - dt / 2) {
      solver.step(time, shakeForce(time))
      time += dt
    }
    list.push(solver.delta.slice())
  }
  return list
}

let generation: number | undefined
function send(kind: StrandPreviewKind, plan: SpanPlan | null | undefined, scale?: number): void {
  self.postMessage(
    {kind, plan, scale, generation},
    plan ? [plan.words.buffer, plan.centers.buffer, plan.ranges.buffer] : [],
  )
}

// Yield to the owner between visibility passes. A newer camera can replace
// the pending job without queuing a full bake for every pointer event.
self.onmessage = ({data}: MessageEvent<StrandPreviewMessage>) => {
  generation = data.generation
  if (data.source || data.update) {
    // An update keeps the groom's own tables from the fit before it.
    const kept = input && {
      path: input.path,
      info: input.info,
      shape: input.shape,
      choices: input.choices,
      spans: input.spans,
      grid,
    }
    const next = data.source ?? ({...kept, ...data.update} as StrandPreviewSource)
    send('orbit', prepare(next, data.scale!), data.scale)
    return
  }
  if (data.turnBudget) {
    send('turn', orbit(data.scale!, data.turnBudget))
    return
  }
  if (data.zoom) {
    view = null
    send('zoom', orbit(data.scale!), data.scale)
    return
  }
  if (data.direction) {
    view = portraitSpans(input, data.direction, data.scale)
    send('portrait', view.portrait)
    return
  }
  const {axes} = view!.samples
  if (data.pass! < 2) {
    poses ??= swing()
    includeView(input, view!.weights, axes, poses[data.pass!], view!.scale)
  } else {
    // A little extra coverage either side of this camera lets a moving
    // head turn before the general orbit list is needed.
    const angle = ((data.pass === 2 ? -1 : 1) * Math.PI) / 20
    const direction = [0, 1, 2].map(j => Math.cos(angle) * axes[6 + j] + Math.sin(angle) * axes[j])
    includeView(input, view!.weights, viewAxes(direction), null, view!.scale)
  }
  if (data.pass === 3) {
    send('moving', movingSpans(view!))
    view = null
  } else send('continue', null)
}
