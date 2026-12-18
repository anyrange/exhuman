// @ts-nocheck -- phase-1 untyped; remove when typed (batch P2)
import {propertyNumber, propertyReadout} from './inspector.js'
import * as T from 'three'
import {createDynamics, profile} from '../dynamics/engine.ts'
import {ringSteps} from '../dynamics/pressure.ts'
import {segments, nearestSegment} from '../dynamics/contact.ts'
import {hasContacts, contactSignature, legacyCuff, prepareContacts} from '../clothing/contact.ts'
import {button, div, h, span, attr, select, toggle, info, section} from './ui.ts'
import './dynamics.css'

export const isLab = tab => tab === 'Dynamics' || tab === 'Animation'
export function dynamics(ctx) {
  let binding,
    engine,
    stage,
    enabled = true,
    mode = 'full',
    display = 'skin',
    last,
    view,
    refresh = () => {}
  let pulse = 0,
    anim = 0,
    gesture,
    interact = true
  let testWeight,
    weightFrame = 0
  const ring = {key: 'thigh_l', t: 0.65, width: 30, depth: 2.5, tilt: 0},
    probe = {radius: 32, depth: 8}
  let guide = true,
    useRing = false,
    useProbe = false,
    override = [null, null]
  const keyframes = new Map()
  function keys() {
    return ctx.motion.active ? keyframes.get(ctx.motion.id) || [] : []
  }
  const active = () => isLab(ctx.tab) && ctx.s.engine === 'epic'
  const layerFor = id => ctx.clothing?.contactLayer?.(id)
  const hasGarments = () =>
    ctx.s.engine === 'epic' &&
    ctx.s.look.clothing !== false &&
    (hasContacts(ctx.s.wardrobe, layerFor) || !!engine?.retained() || !!engine?.recovering())
  const scene = new T.Group(),
    ray = new T.Raycaster()
  const loop = new T.LineLoop(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({color: 0xffc07d, depthTest: false, transparent: true, opacity: 0.95}),
  )
  loop.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * ringSteps), 3))
  loop.frustumCulled = false
  loop.renderOrder = 8
  const ball = new T.Mesh(
    new T.SphereGeometry(1, 32, 24),
    new T.MeshPhongMaterial({color: 0x66d5e0, transparent: true, opacity: 0.49, depthWrite: false}),
  )
  const heat = new T.Points(
    new T.BufferGeometry(),
    new T.PointsMaterial({size: 0.004, vertexColors: true, transparent: true, opacity: 0.88, depthWrite: false}),
  )
  heat.frustumCulled = false
  scene.add(loop, ball, heat)
  function inspectContact() {
    const band = ctx.sub === 'Ring',
      o = band ? ring : probe
    ctx.inspector.select({
      key: band ? 'ring' : 'probe',
      title: band ? 'Compression ring' : 'Pressure probe',
      icon: 'Activity',
      valid: () => (band ? useRing : useProbe),
      render(watch) {
        const field = (label, key, min, max) =>
          propertyNumber(
            watch,
            label,
            () => o[key],
            value => {
              o[key] = value
              if (active()) render()
            },
            () => ({min, max}),
            1,
          )
        return div(
          'pad stack',
          band
            ? propertyReadout(watch, 'Segment', () => ring.key.replaceAll('_', ' '))
            : propertyReadout(watch, 'Vertex', () => String(probe.vertex)),
          band ? field('Width (mm)', 'width', 6, 80) : field('Radius (mm)', 'radius', 10, 90),
          band && field('Tilt (°)', 'tilt', -35, 35),
          field('Indentation (mm)', 'depth', 0, 18),
        )
      },
    })
  }
  function attach() {
    if (stage === ctx.stage) return
    stage = ctx.stage
    scene.removeFromParent()
    stage.figure.group.add(scene)
    const canvas = stage.renderer.domElement
    const pick = e => {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(
        {x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height},
        stage.camera,
      )
      const mesh = stage.figure.mesh,
        hit = ray.intersectObject(mesh, false)[0]
      if (!hit) return false
      const point = mesh.worldToLocal(hit.point)
      if (ctx.sub === 'Ring') {
        const {key, t} = nearestSegment(point, engine.ids, view.joints, e.shiftKey ? ring.key : null)
        ring.key = key
        ring.t = t
        useRing = true
      } else {
        let distance = Infinity
        for (const vert of [hit.face.a, hit.face.b, hit.face.c]) {
          const i = mesh.geometry.userData.toWelded?.[vert] ?? vert
          const d = new T.Vector3().fromArray(view.positions, 3 * i).distanceToSquared(point)
          if (d < distance) {
            probe.vertex = i
            distance = d
          }
        }
        useProbe = true
      }
      render()
      return true
    }
    canvas.addEventListener(
      'pointerdown',
      e => {
        if (
          !active() ||
          ctx.tab !== 'Dynamics' ||
          !enabled ||
          !interact ||
          !['Ring', 'Probe'].includes(ctx.sub) ||
          e.button ||
          e.altKey ||
          !last ||
          !pick(e)
        )
          return
        gesture = e.pointerId
        canvas.setPointerCapture(gesture)
        e.stopImmediatePropagation()
        e.preventDefault()
        inspectContact()
        ctx.panel(true)
      },
      true,
    )
    canvas.addEventListener(
      'pointermove',
      e => {
        if (gesture !== e.pointerId) return
        e.stopImmediatePropagation()
        pick(e)
        ctx.refresh()
      },
      true,
    )
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      canvas.addEventListener(
        type,
        e => {
          if (e.pointerId === gesture) {
            gesture = null
            ctx.panel(true)
          }
        },
        true,
      )
  }
  function settings() {
    const s = profile(ctx.s.dynamics)
    if (testWeight != null) s.weight = testWeight
    if (mode === 'bones') s.softness = 0
    if (mode === 'tissue') s.joints = 0
    return s
  }
  function controls() {
    return {
      override,
      keys: keys(),
      ring: useRing ? ring : null,
      probe: useProbe && probe.vertex != null ? probe : null,
      cuff: legacyCuff(ctx.s.look, ctx.s.wardrobe),
      impulse: pulse ? {x: pulse, y: -pulse * 0.45, z: 0} : null,
    }
  }
  // Only authored data participates in the motion cache key. Contact
  // samplers are local to a solve and never cross a worker boundary.
  const wardrobe = () => (ctx.s.engine === 'epic' && ctx.s.look.clothing !== false ? ctx.s.wardrobe : undefined)
  function tools() {
    return {...controls(), ...contactSignature(wardrobe())}
  }
  function committedTools() {
    return {...structuredClone(controls()), ...prepareContacts(wardrobe(), undefined, ctx.model)}
  }
  function update(source, time = 0, seek = false, checkpoint) {
    const lab = active(),
      worn = hasGarments(),
      standing = source.stance != null
    if (!lab) {
      scene.visible = false
      if ((!worn && !standing) || source.baked) {
        engine?.clearGarments()
        return (view = source)
      }
    } else attach()
    if (binding !== ctx.model) {
      binding = ctx.model
      engine = createDynamics(ctx.runtime.root, binding)
      heat.geometry.dispose()
      heat.geometry = new T.BufferGeometry()
      for (const k of ['position', 'color'])
        heat.geometry.setAttribute(k, new T.BufferAttribute(new Float32Array(binding.positions.length), 3))
    }
    const live = controls()
    if (worn) {
      Object.assign(live, prepareContacts(wardrobe(), layerFor, ctx.model))
      live.contactTime = ctx.motion.active ? time * 1000 : performance.now()
    } else engine.clearGarments()
    if (!lab) {
      if (!standing) return (view = engine.garments(source, ctx.s.dynamics, live))
      // Use project materials and clothing, without lab probes, overrides,
      // debug drawing or the comparison switch.
      if (seek) engine.reset()
      return (view = engine.step(
        source,
        ctx.s.dynamics,
        {
          ...live,
          override: null,
          keys: null,
          ring: null,
          probe: null,
          impulse: null,
        },
        time,
      ))
    }
    live.pressureMap = display === 'pressure'
    if (checkpoint !== undefined) engine.restore(checkpoint)
    else if (seek) engine.reset()
    last = source
    if (enabled && !source.baked) {
      view = engine.step(source, settings(), live, time)
      if (ctx.tab === 'Dynamics' && ctx.sub === 'Load' && !ctx.motion.active) view.loadPreview = true
    } else {
      engine.clearGarments()
      view = source
    }
    const d = view.dynamics
    scene.visible = !!d
    if (d) {
      loop.visible = useRing && guide
      ball.visible = !!d.probe
      if (loop.visible) {
        const a = loop.geometry.attributes.position
        a.array.set(d.bands.at(-1).loop)
        a.needsUpdate = true
      }
      if (ball.visible) {
        ball.position.copy(d.probe.center)
        ball.scale.setScalar(d.probe.radius)
      }
      heat.visible = display !== 'skin'
      if (heat.visible) {
        heat.material.depthTest = display !== 'pressure'
        const {position, color} = heat.geometry.attributes
        let n = 0
        for (let i = 0, k = 0; i < d.pressure.length; i++, k += 3) {
          const p = view.positions,
            r = source.positions
          const x =
            display === 'pressure'
              ? d.pressure[i]
              : Math.min(1, Math.hypot(p[k] - r[k], p[k + 1] - r[k + 1], p[k + 2] - r[k + 2]) / 0.02)
          if (x < 0.015) continue
          position.setXYZ(
            n,
            p[k] + view.normals[k] * 0.0008,
            p[k + 1] + view.normals[k + 1] * 0.0008,
            p[k + 2] + view.normals[k + 2] * 0.0008,
          )
          color.setXYZ(n++, Math.min(1, x * 2), 0.85 - 0.66 * x, 1 - x)
        }
        heat.geometry.setDrawRange(0, n)
        position.needsUpdate = color.needsUpdate = true
      }
    }
    refresh()
    return view
  }
  function render(weightOnly = false) {
    cancelAnimationFrame(weightFrame)
    weightFrame = 0
    if (!ctx.stage || !ctx.model) return
    if (ctx.motion.active) {
      if (!weightOnly || !ctx.stage.model?.preview) ctx.motion.redraw()
    } else {
      const frame = update(ctx.model, 0, true)
      if (weightOnly && frame.loadPreview && !pulse) frame.weightOnly = true
      ctx.stage.update(frame, ctx.s.look)
    }
    ctx.refresh()
  }
  function switchPage() {
    if (ctx.tab !== 'Dynamics' || ctx.sub !== 'Load') testWeight = undefined
    if (!active()) {
      scene.visible = false
      cancelAnimationFrame(anim)
      pulse = 0
      refresh = () => {}
    }
    render()
  }
  function status() {
    const element = div('dyn-state')
    const values = sideLabels.map(name => {
      const meter = h('i'),
        label = span('', '—')
      element.append(div('dyn-foot', span('', name), div('dyn-meter', meter), label))
      return {meter, label}
    })
    const sub = span('dyn-caption')
    element.append(sub)
    refresh = () => {
      const d = view?.dynamics
      values.forEach(({meter, label}, i) => {
        const x = d?.loads[i] || 0
        label.textContent = d ? Math.round(100 * x) + '%' : '—'
        meter.style.width = Math.min(100, (x / 3) * 100) + '%'
      })
      sub.textContent = view?.baked
        ? 'Baked surface · live solve bypassed'
        : !d
          ? 'Original surface'
          : ctx.sub === 'Ring' && useRing
            ? 'Peak indentation ' +
              (1000 * d.bands.at(-1).peak).toFixed(1) +
              ' mm' +
              (view.refinement ? ' · 4× local detail' : '')
            : 'Sole samples ' + d.feet.map(x => x.contactSamples).join(' / ') + ' · Finger contacts ' + d.touch.count
    }
    refresh()
    return element
  }
  const sideLabels = ['Left', 'Right']
  function compare() {
    const on = toggle('Dynamics', enabled, value => {
      enabled = value
      render()
    })
    return div(
      'dyn-controls',
      div(
        'split',
        on,
        select(
          'Overlay',
          [
            ['skin', 'Surface'],
            ['pressure', 'Pressure'],
            ['delta', 'Displacement'],
          ],
          display,
          x => {
            display = x
            render()
          },
          'slim',
        ),
      ),
      select(
        'Response',
        [
          ['full', 'Joints + tissue'],
          ['bones', 'Joints only'],
          ['tissue', 'Tissue only'],
        ],
        mode,
        x => {
          mode = x
          render()
        },
      ),
      status(),
    )
  }
  function range(label, read, write, min, max, step = 1, unit = '%') {
    const value = span('dyn-number')
    const bar = attr(h('input', 'dyn-range'), {type: 'range', min, max, step, 'aria-label': label})
    ctx.watch(() => {
      const x = read()
      bar.value = x
      value.textContent = Number(x.toFixed(step < 1 ? 1 : 0)) + ' ' + unit
      bar.style.setProperty('--fill', (100 * (x - min)) / (max - min) + '%')
    })
    bar.oninput = () => write(+bar.value, 'drag')
    bar.onchange = bar.onpointercancel = () => write(+bar.value, 'commit')
    return div('dyn-slider', div('split', span('', label), value), bar)
  }
  function change(key, value, phase) {
    ctx.edit(
      s => {
        s.dynamics = {...profile(s.dynamics), [key]: value}
      },
      phase,
      {scene: false},
    )
    render()
  }
  function weightControls() {
    // Test the current pose without changing project history or the inputs
    // of a parked Body loop. Only Apply makes this a simulation edit.
    const projectWeight = () => profile(ctx.s.dynamics).weight
    const read = () => testWeight ?? projectWeight()
    const drawWeight = () => {
      if (!ctx.loading) render(true)
      else weightFrame = 0
    }
    function preview(value, phase) {
      if (value !== read()) {
        testWeight = value === projectWeight() ? undefined : value
        if (!weightFrame) weightFrame = requestAnimationFrame(drawWeight)
      }
      if (phase !== 'drag' && weightFrame) drawWeight()
    }
    const apply = button(
      'Apply weight',
      () => {
        if (testWeight == null) return
        const weight = testWeight
        testWeight = undefined
        change('weight', weight, 'commit')
      },
      'Check',
      'secondary',
      'Use this weight for the project and future bakes',
    )
    const revert = button('Revert', () => preview(projectWeight(), 'commit'), 'RotateCcw', 'secondary')
    ctx.watch(() => {
      apply.disabled = revert.disabled = testWeight == null
    })
    return [
      range('Weight', read, preview, 0, 300),
      div('dyn-actions', ...[0, 100, 200, 300].map(x => button(x + '%', () => preview(x, 'commit'), '', 'secondary'))),
      div('dyn-actions', apply, revert),
      info('Leaving Load discards the preview. Apply weight to change the project and update the next bake.'),
    ]
  }
  const param = (key, label, min = 0, max = 200) =>
    range(
      label,
      () => profile(ctx.s.dynamics)[key],
      (x, p) => change(key, x, p),
      min,
      max,
    )
  function shot() {
    const box = div('stack')
    for (const [i, side] of sideLabels.entries()) {
      const control = range(
        side + ' load',
        () => 100 * (override[i] ?? 1),
        x => {
          override[i] = x * 0.01
          render()
        },
        0,
        300,
      )
      control.hidden = override[i] === null
      box.append(
        toggle('Override ' + side.toLowerCase() + ' foot', override[i] !== null, x => {
          override[i] = x ? 1 : null
          control.hidden = !x
          render()
        }),
        control,
      )
    }
    if (ctx.tab === 'Animation') {
      const save = button(
        'Key this load',
        () => {
          if (!ctx.motion.active || override.every(x => x == null))
            return ctx.notify('Pause a clip and enable a foot override first.')
          ctx.motion.pause()
          const time = ctx.motion.time,
            frames = keys().filter(x => Math.abs(time - x.time) > 0.016)
          frames.push({time, loads: override.slice()})
          keyframes.set(
            ctx.motion.id,
            frames.sort((a, b) => a.time - b.time),
          )
          override = [null, null]
          render()
          ctx.panel(true)
        },
        'Check',
        'secondary',
      )
      const clear = button(
        'Clear keys (' + keys().length + ')',
        () => {
          keyframes.delete(ctx.motion.id)
          render()
          ctx.panel(true)
        },
        'X',
        'secondary',
      )
      box.append(
        div('dyn-actions', save, clear),
        info(
          'Key a correction at the playhead. It fades within 0.18 seconds on each side. Keys stay in this session and are included in bakes.',
        ),
      )
    }
    box.append(info('Overrides affect preview and bake. A raised foot stays unloaded.'))
    return box
  }
  function impulse() {
    cancelAnimationFrame(anim)
    const start = performance.now()
    const tick = t => {
      const s = settings(),
        time = (t - start) * 0.001
      pulse =
        time > 1.5
          ? 0
          : 0.019 *
            s.inertia *
            0.01 *
            Math.sin(time * Math.sqrt(180 + s.elasticity * 6.1)) *
            Math.exp(-time * (2 + s.damping * 0.055))
      if (active() && !ctx.loading) {
        render()
        if (time <= 1.5) anim = requestAnimationFrame(tick)
      }
    }
    anim = requestAnimationFrame(tick)
  }
  function focusRing() {
    const loop = view?.dynamics?.bands[0]?.loop
    if (!loop) return ctx.notify('Enable Dynamics and show the ring first.')
    ctx.view.detail(Array.from({length: loop.length / 3}, (_, i) => loop.subarray(3 * i, 3 * i + 3)))
  }
  function panel() {
    const whole = div('param-body dynamics-panel'),
      top = div('pad stack', compare())
    const focus = (id, label) =>
      button(
        label,
        () => {
          ctx.side = 'both'
          ctx.focus(id)
        },
        '',
        'secondary',
      )
    top.append(
      div(
        'dyn-actions',
        focus('full', 'Body'),
        focus('legs', 'Legs'),
        focus('feet', 'Both feet'),
        focus('handPair', 'Hands'),
      ),
    )
    if (ctx.motion.active)
      top.append(
        button(
          ctx.motion.playing ? 'Pause clip' : 'Resume clip',
          () => {
            ctx.motion.play()
            ctx.panel(true)
          },
          ctx.motion.playing ? 'Pause' : 'Play',
          'secondary fill',
        ),
      )
    whole.append(top)
    const area = div('pad stack dyn-tools')
    if (ctx.sub === 'Load') {
      area.append(
        h('h3', '', 'Applied load'),
        ...weightControls(),
        param('lateral', 'Right ← balance → left', -100, 100),
        param('forward', 'Heel ← lean → toes', -100, 100),
        param('gravity', 'Gravity'),
        button('Apply impulse', impulse, 'Activity', 'secondary fill'),
        info('100% is resting load per foot in a balanced stance. The meters show estimated support.'),
      )
      whole.append(area, section(ctx, 'Contact overrides', shot()))
    } else if (ctx.sub === 'Ring' || ctx.sub === 'Probe') {
      const band = ctx.sub === 'Ring',
        o = band ? ring : probe
      const tool = (label, key, min, max, unit) =>
        range(
          label,
          () => o[key],
          x => {
            o[key] = x
            render()
          },
          min,
          max,
          band && key === 'depth' ? 0.1 : 1,
          unit,
        )
      area.append(
        h('h3', '', band ? 'Compression ring' : 'Pressure probe'),
        toggle(band ? 'Show ring' : 'Show probe', band ? useRing : useProbe, x => {
          if (band) useRing = x
          else {
            useProbe = x
            if (x && probe.vertex == null)
              probe.vertex = engine.regions.legs[Math.floor(engine.regions.legs.length / 2)]
          }
          render()
        }),
        toggle('Drag on the body', interact, x => (interact = x)),
        info(
          'Drag on the skin to place the ' +
            (band ? 'ring. Shift locks the segment.' : 'probe.') +
            ' Alt-drag to orbit.',
        ),
      )
      if (band) {
        const labels = {
          torso: 'Torso',
          neck: 'Neck',
          thigh: 'Thigh',
          calf: 'Calf',
          foot: 'Foot',
          upperarm: 'Upper arm',
          forearm: 'Forearm',
          palm: 'Palm',
        }
        const list = Object.keys(segments).map(k => {
          const [part, side] = k.split('_')
          return [k, (side ? (side === 'l' ? 'Left · ' : 'Right · ') : '') + (labels[part] || part)]
        })
        area.append(
          div(
            'split',
            toggle('Show guide line', guide, x => {
              guide = x
              render()
            }),
            button('Focus ring', focusRing, 'Scan', 'secondary'),
          ),
          select('Ring segment', list, ring.key, k => {
            ring.key = k
            useRing = true
            inspectContact()
            render()
            ctx.panel(true)
          }),
          range(
            'Along segment',
            () => ring.t * 100,
            x => {
              ring.t = x * 0.01
              render()
            },
            0,
            100,
            0.1,
          ),
          tool('Width', 'width', 6, 80, 'mm'),
          tool('Tilt', 'tilt', -35, 35, '°'),
        )
      } else area.append(tool('Radius', 'radius', 10, 90, 'mm'))
      area.append(
        tool('Indentation', 'depth', 0, 18, 'mm'),
        button(
          'Clear tools',
          () => {
            useRing = useProbe = false
            render()
            ctx.panel(true)
          },
          'X',
          'secondary fill',
        ),
      )
      whole.append(area)
    } else {
      area.append(
        h('h3', '', 'Response'),
        param('softness', 'Tissue softness'),
        param('joints', 'Joint compliance'),
        param('spread', 'Toe spread'),
        param('friction', 'Plant friction', 0, 100),
        param('inertia', 'Inertia'),
        param('elasticity', 'Elastic recovery'),
        param('damping', 'Damping'),
        toggle('Finger contact', settings().self, x => change('self', x, 'commit')),
        toggle('Stocking compression', settings().cuffs, x => change('cuffs', x, 'commit')),
      )
      whole.append(
        area,
        section(
          ctx,
          'Regional softness',
          ['feet', 'legs', 'torso', 'arms', 'hands'].map(k => param(k, k[0].toUpperCase() + k.slice(1))),
          true,
        ),
      )
    }
    return whole
  }
  function enter() {
    if (ctx.tab === 'Dynamics' && ctx.sub === 'Ring') useRing = true
    switchPage()
  }
  function clear() {
    cancelAnimationFrame(weightFrame)
    weightFrame = 0
    testWeight = undefined
    cancelAnimationFrame(anim)
    pulse = 0
    engine = binding = last = view = null
    override = [null, null]
    keyframes.clear()
    useRing = useProbe = false
    scene.visible = false
    delete probe.vertex
  }
  return {
    panel,
    compare,
    shot,
    update,
    enter,
    focusRing,
    hide() {
      scene.visible = false
    },
    clear,
    active,
    settings,
    tools,
    committedTools,
    hasGarments,
    recovering: () => hasGarments() && !!engine?.recovering(),
    get enabled() {
      return enabled
    },
    get frame() {
      return view
    },
  }
}
