"""Continuous sweater and pullover solves on joined 10 Hz Dynamic samples."""
import base64
import json
import sys
import time

import numpy as np
from scipy.spatial import cKDTree

from body import Body, mesh
from pullover import Supports


def decode(packet):
    # Coordinates centered one metre above the floor, 0.05 mm resolution.
    raw = base64.b64decode(packet, validate=True)
    p = np.frombuffer(raw, '<i2').reshape(50, -1, 3).astype('f4') / 20000
    p[:, :, 1] += 1
    return p


def progress(fraction):
    if '--progress' in sys.argv:
        print(json.dumps({'progress': fraction}), file=sys.__stdout__, flush=True)


def bake_motion(job, solver):
    started = time.monotonic()
    if job['type'] not in ('sweater', 'knitCrew', 'hoodie'):
        raise ValueError('Expected a sweater or pullover')
    poses, skin = decode(job['motion']), decode(job['body'])
    p, f = mesh(poses[0].ravel(), job['indices'])
    body = Body(skin[0].ravel(), job['bodyIndices'])
    regions, (rest, faces, zones, grip), pullover = solver.pattern(job, p, f)
    if pullover is not None:
        body = Supports(body, job.get('supports', []), decode)
    elif 3 not in zones:
        raise ValueError('Missing foldover neck')
    pins = np.zeros(len(rest), bool)
    sim, margin = solver.make_solver(rest, faces, zones, grip, pins, job['physical'], True, pullover)
    if pullover is not None and job.get('preSettled') is True:
        # User-saved drapes already contain static deflection under gravity.
        # Integrate perturbations about that loaded equilibrium instead of
        # adding the weight of the fabric twice. Automatic fits always start
        # from the unsolved cut and settle here at full gravity.
        sim.config.gravity = 0.
    state = sim.create_state()
    # The panel samples are actual cut vertices. Transport their local
    # motion with the skinned reference, retaining relative velocity and
    # solver history. Rest lengths stay fixed throughout the loop.
    ids = pullover.ids if pullover is not None else cKDTree(p).query(rest)[1]
    targets = poses[:, ids]
    count, stride, start, overlap = len(poses), 12, 90, 5
    if pullover is not None:
        # The solver state travels with the skinned reference. Retain world
        # inertia in that accelerating frame. Distribute each change of
        # velocity over a sample interval instead of a 10 Hz kick.
        acceleration = (np.roll(targets, -1, axis=0) + np.roll(targets, 1, axis=0)
                        - 2*targets) / (stride * sim.config.dt)**2
    steps = start + (count + overlap - 1) * stride
    offsets = []
    for step in range(1, steps+1):
        key, rem = divmod(max(0, step-start), stride)
        a, b = key % count, (key+1) % count
        if step > start:
            t = np.float32(rem / stride)
            target = targets[a] + t * (targets[b]-targets[a])
            state.positions += target - sim.target
            sim.target = target
            points = skin[a] + t * (skin[b]-skin[a])
            if pullover is None:
                body.refit(points)
            else:
                state.velocity -= sim.config.dt * (acceleration[a] + t * (acceleration[b]-acceleration[a]))
                body.refit(points, a, b, t)
        solver.advance(sim, state, body, pins, margin)
        if step % 6 == 0:
            progress(.65 * step / steps)
        if step >= start and not rem:
            delta = state.positions - sim.target
            if key < count:
                offsets.append(delta)
            else:
                offsets[a] += (delta-offsets[a]) * (1-a/overlap)

    # Check contact after blending the matching poses at the loop seam.
    fixed = np.zeros(len(p), bool)
    # Interpolation depends on the first cut and proxy, never on a pose.
    # Reuse the exact same neighbours and weights through all 50 samples.
    stencil = list(solver.transfer_weights(p, rest if pullover is not None else rest[zones != 3]))
    output = np.empty(poses.shape, '<f4')
    min_gap = np.inf
    for i, delta in enumerate(offsets):
        if pullover is None:
            body.refit(skin[i])
            displacement = solver.transfer_knit(p, regions, rest, zones, delta, stencil)
        else:
            body.refit(skin[i], i, i, 0)
            displacement = solver.transfer(p, rest, delta, stencil)
        q = solver.finish(poses[i], displacement, regions, body, margin, fixed, pullover is None)
        if pullover is not None:
            pullover.preserve_faces(poses[i], q, f, body, margin, fixed)
        if not np.isfinite(q).all() or np.max(np.abs(q-poses[i])) > .12:
            raise ValueError(f'Unstable sweater at key {i}')
        if pullover is None and len(body.crossings(q, f)):
            raise ValueError(f'Sweater crosses body at key {i}')
        output[i] = q
        progress(.65 + (.35 if pullover is None else .20) * (i+1)/count)
    if pullover is not None:
        pullover.preserve_motion(poses, output, f)
        progress(.9)
        for i, q in enumerate(output):
            body.refit(skin[i], i, i, 0)
            if not np.isfinite(q).all() or np.max(np.abs(q-poses[i])) > .12:
                raise ValueError(f'Unstable pullover at key {i}')
            # Check the true wearer separately from the pleat contact patch.
            # A small detached fitting can sit wholly inside an obstacle
            # without producing a triangle intersection.
            min_gap = min(min_gap, float(body.skin.closest(q)[0].min()))
            if min_gap < -.0001:
                raise ValueError(f'Pullover inside wearer at key {i}')
            try:
                if len(body.crossings(q, f)):
                    raise ValueError('Pullover crosses body')
            except ValueError as error:
                raise ValueError(f'{error} at key {i}') from error
            progress(.90 + .10 * (i+1)/count)
    stats = dict(backend=sim.backend_name, steps=steps, particles=len(rest), crossings=0,
                 seconds=round(time.monotonic()-started, 3))
    if pullover is not None:
        stats.update(supports=len(body.cloth), supportCrossings=body.support_crossings,
                     minGapMm=min_gap*1000,
                     preSettled=job.get('preSettled') is True)
    return dict(result=base64.b64encode(output).decode(), stats=stats)
