"""NeDO garment physics via the pinned two-layer reference kernels.

The backend selects Warp's CPU or CUDA device for mesh queries, Divide and
Truncate (DAT), elasticity, pleats and friction. Both use the verified native
CPU NeDO network in FP32. No MLX or torch dependency in this environment.
"""
import numpy as np
import warp as wp

from nedo_metal.two_layers import broadphase, forces, truncate
from nedo_metal.two_layers.geometry import triangle_closest_point
from nedo_metal.two_layers.scene import DT, Sequence, rest_geometry
from nedo_sim.core import LearnedOptimizer, MeshGraph, load_weights
from nedo_sim.core.native_bridge import get_native_backend

wp.set_module_options({'enable_backward': False})

QUERY_RADIUS = .007
GAMMA = .85
MAX_PAIRS = 2_097_152


@wp.kernel
def bounds(x: wp.array[wp.vec3], ids: wp.array2d[int],
           low: wp.array[wp.vec3], high: wp.array[wp.vec3]):
    i = wp.tid()
    a = x[ids[i, 0]]
    b = x[ids[i, 1]]
    c = a
    if ids.shape[1] == 3:
        c = x[ids[i, 2]]
    low[i] = wp.min(a, wp.min(b, c))
    high[i] = wp.max(a, wp.max(b, c))


@wp.kernel
def search(x: wp.array[wp.vec3], ids: wp.array2d[int], tree: wp.uint64, radius: float,
           count: wp.array[int], left: wp.array[int], right: wp.array[int]):
    # Exclude incident primitives. A shared scene lets different garments
    # interact with exactly the same contact rules as adjacent draped layers.
    i = wp.tid()
    vt = ids.shape[1] == 3
    a, b = i, i
    if not vt:
        a = int(ids[i, 0])
        b = int(ids[i, 1])
    p, q = x[a], x[b]
    pad = wp.vec3(radius)
    query = wp.bvh_query_aabb(tree, wp.min(p, q) - pad, wp.max(p, q) + pad)
    j = int(0)
    while wp.bvh_query_next(query, j):
        if not vt and j <= i:
            continue
        c, d = ids[j, 0], ids[j, 1]
        if a == c or a == d or b == c or b == d:
            continue
        delta = wp.vec3(0.0)
        if vt:
            e = ids[j, 2]
            if a == e:
                continue
            nearest, _ = triangle_closest_point(x[c], x[d], x[e], p)
            delta = p - nearest
        else:
            st = wp.closest_point_edge_edge(p, q, x[c], x[d], 1.e-5)
            delta = (p + st[0]*(q-p)) - (x[c] + st[1]*(x[d]-x[c]))
        if wp.length_sq(delta) < radius * radius:
            row = wp.atomic_add(count, 0, 1)
            if row < left.shape[0]:
                left[row] = i
                right[row] = j
            else:
                break


class Pairs:
    """Refit one Warp BVH per primitive type and grow buffers without dropping pairs."""
    def __init__(self, ids, n):
        self.ids = ids
        self.queries = n if ids.shape[1] == 3 else len(ids)
        self.low, self.high = (wp.empty(len(ids), wp.vec3) for _ in range(2))
        self.tree = None
        self.count = wp.empty(1, int)
        self.buffers = [wp.empty(self.queries, int) for _ in range(2)]

    def detect(self, x):
        wp.launch(bounds, len(self.ids), inputs=[x, self.ids, self.low, self.high])
        if self.tree is None:
            self.tree = wp.Bvh(self.low, self.high)
        else:
            self.tree.refit()
        while True:
            self.count.zero_()
            wp.launch(search, self.queries, inputs=[x, self.ids, self.tree.id, QUERY_RADIUS + 2.e-6,
                                                    self.count, *self.buffers])
            size = int(self.count.numpy()[0])
            capacity = len(self.buffers[0])
            if size <= capacity:
                self.size = size
                self.rows = [buf[:size] for buf in self.buffers] if size else []
                return
            if capacity >= MAX_PAIRS:
                raise ValueError('NeDO contact pair limit exceeded')
            self.buffers = [wp.empty(min(capacity * 2, MAX_PAIRS), int) for _ in range(2)]


@wp.kernel
def pleats(x: wp.array[wp.vec3], ids: wp.array2d[int], coefficients: wp.array2d[float],
           gradient: wp.array[wp.vec3]):
    # Same signed hinge and length derivatives as garment.pleat_gradient.
    i = wp.tid()
    l, r = ids[i, 0], ids[i, 1]
    target, stiffness = coefficients[i, 0], coefficients[i, 1]
    if ids.shape[1] == 2:
        diff = x[l] - x[r]
        length = wp.length(diff)
        if length > 1.e-7:
            force = stiffness * (length - target) * diff / length
            wp.atomic_add(gradient, l, force)
            wp.atomic_add(gradient, r, -force)
        return
    a, b = ids[i, 2], ids[i, 3]
    edge = x[b] - x[a]
    ee = wp.length_sq(edge)
    if ee < 1.e-14:
        return
    axis = edge / wp.sqrt(ee)
    tl = wp.dot(x[l]-x[a], edge) / ee
    tr = wp.dot(x[r]-x[a], edge) / ee
    u, v = x[l]-x[a]-tl*edge, x[r]-x[a]-tr*edge
    uu, vv = wp.length_sq(u), wp.length_sq(v)
    if wp.min(uu, vv) < 1.e-12:
        return
    delta = wp.atan2(-wp.dot(axis, wp.cross(u, v)), -wp.dot(u, v)) - target
    factor = stiffness * (delta - 6.283185307 * wp.round(delta / 6.283185307))
    gl = -wp.cross(axis, u)/uu
    gr = wp.cross(axis, v)/vv
    gb = -tl*gl-tr*gr
    wp.atomic_add(gradient, l, factor*gl)
    wp.atomic_add(gradient, r, factor*gr)
    wp.atomic_add(gradient, a, factor*(-gl-gr-gb))
    wp.atomic_add(gradient, b, factor*gb)


class Solver:
    def __init__(self, scene, mask, fabric, folds, tacks):
        self.n = len(mask)
        self.mask = mask
        self.native = get_native_backend()
        if self.native is None:
            raise RuntimeError('Native NeDO CPU network is missing')
        self.net = LearnedOptimizer(*load_weights())
        self.history = self.net.initial_history(self.n)
        edges, hinges, weights, dm, area, mass = rest_geometry(scene)
        self.graph = MeshGraph.build(edges, self.n)

        self.faces = wp.array(scene.faces, dtype=int)
        self.edges = wp.array(edges, dtype=int)
        self.mass = wp.array(mass * (fabric[:, 0] / 250))
        area *= fabric[scene.faces, 2].mean(axis=1)
        weights *= fabric[hinges[:, 2:], 1].mean(axis=1)
        self.elastic = [self.faces, wp.array(dm), wp.array(area), wp.array(hinges), wp.array(weights)]
        self.rows = wp.array(np.arange(max(len(hinges), len(scene.faces)), dtype=np.int32))
        self.pleats = []
        if folds is not None:
            ids = folds[:, :4].astype(np.int32)
            edge = scene.rest[ids[:, 2]] - scene.rest[ids[:, 3]]
            coeff = folds[:, 4:].copy()
            coeff[:, 1] = .006 * coeff[:, 1]**2 * np.linalg.norm(edge, axis=1)
            self.pleats.append((wp.array(ids), wp.array(coeff)))
        if tacks is not None:
            self.pleats.append((wp.array(tacks[:, :2], dtype=int), wp.array(tacks[:, 2:])))

        self.body = wp.array(scene.bodies[0], dtype=wp.vec3)
        self.body_faces = wp.array(scene.body_faces, dtype=int)
        self.mesh = wp.Mesh(self.body, wp.array(scene.body_faces.ravel(), dtype=int))
        self.hints = wp.full(self.n, -1, dtype=int)
        self.no_hints = wp.empty(0, wp.vec4)
        self.planes = [wp.empty((self.n, 1), wp.vec3) for _ in range(3)]

        self.vt, self.ee = Pairs(self.faces, self.n), Pairs(self.edges, self.n)
        self.boxes = [wp.empty((size, 2), wp.vec3) for size in (self.n, len(self.faces), len(edges))]
        self.reference = None
        self.grad, self.disp = (wp.empty(self.n, wp.vec3) for _ in range(2))
        self.fractions = wp.empty(self.n, float)
        self.refresh = wp.empty(1, int)
        self.no_counts = wp.empty(0, int)

    def detect(self, x):
        self.reference = wp.clone(x)
        self.vt.detect(x)
        self.ee.detect(x)

    def project(self, x, proposed):
        if self.reference is None:
            self.detect(x)
        vb, fb, eb = self.boxes
        wp.launch(truncate._init_projection, self.n,
                  inputs=[proposed, x, self.disp, vb, self.fractions, self.refresh])
        if self.vt.size or self.ee.size:
            wp.launch(truncate._build_prim_bounds, max(len(fb), len(eb)),
                      inputs=[x, self.disp, self.faces, self.edges, fb, eb])
        if self.vt.size:
            wp.launch(truncate._vt_truncate, self.vt.size,
                      inputs=[x, self.disp, vb, fb, self.faces, *self.vt.rows,
                              self.no_counts, self.vt.size, GAMMA, self.fractions])
        if self.ee.size:
            wp.launch(truncate._ee_truncate, self.ee.size,
                      inputs=[x, self.disp, eb, self.edges, *self.ee.rows,
                              self.no_counts, self.ee.size, GAMMA, self.fractions])
        radius = GAMMA * QUERY_RADIUS / 2
        wp.launch(truncate._apply_truncation, self.n,
                  inputs=[self.reference, x, self.disp, self.fractions, radius, proposed,
                          radius*(1-1.e-6), -1, self.refresh])
        if self.refresh.numpy()[0]:
            self.detect(proposed)
        return proposed

    def gradient(self, x, inertial, previous):
        wp.launch(forces.vertex_gradient, self.n,
                  inputs=[x, inertial, previous, self.mass, DT, 9.81, *self.planes,
                          .005, 2000., .7, .01 * DT, self.grad])
        wp.launch(forces.elasticity_gradient, len(self.rows),
                  inputs=[x, *self.elastic, 15., 40., -2.75e11, self.rows, 0, self.n, self.grad])
        contact = [.002, 1000., .8, .01 * DT]
        if self.vt.size:
            wp.launch(forces.cloth_vt_gradient, self.vt.size,
                      inputs=[x, previous, self.faces, *self.vt.rows, *contact, self.grad])
        if self.ee.size:
            wp.launch(forces.cloth_ee_gradient, self.ee.size,
                      inputs=[x, previous, self.edges, *self.ee.rows, *contact, 1.e-5, self.grad])
        for ids, coeff in self.pleats:
            wp.launch(pleats, len(ids), inputs=[x, ids, coeff, self.grad])
        return self.grad.numpy()

    def advance(self, prev, body, next_body, inertia, iterations):
        previous = wp.array(prev, dtype=wp.vec3)
        inertial = wp.array(inertia, dtype=wp.vec3)
        self.body.assign(next_body)
        self.mesh.refit()
        wp.launch(broadphase.body_planes, self.n,
                  inputs=[previous, wp.array(body, dtype=wp.vec3), self.body, self.body_faces,
                          self.mesh.id, self.hints, self.no_hints, *self.planes])
        candidate = self.project(previous, wp.clone(inertial))
        points = candidate.numpy()
        for _ in range(iterations):
            grad = self.gradient(candidate, inertial, previous)
            update, self.history = self.native.network_forward(
                self.net, grad, self.history, self.mask, self.graph)
            update[self.mask] = 0
            candidate = self.project(candidate, wp.array(points + update, dtype=wp.vec3))
            accepted = candidate.numpy()
            self.history.last_update = accepted - points
            points = accepted
        return points.copy()


def portable(backend, iterations, x, faces, mask, bodies, body_faces, fabric, folds, tacks):
    wp.init()
    if backend == 'cuda' and not wp.get_cuda_devices():
        raise RuntimeError('Warp found no usable NVIDIA CUDA device')
    device = wp.get_device(backend)
    scene = Sequence(x, x, np.zeros_like(x), faces, np.zeros(len(faces), np.int32),
                     bodies, np.arange(len(bodies))/10, body_faces)
    with wp.ScopedDevice(device):
        solver = Solver(scene, mask, fabric, folds, tacks)

    def advance(prev, body, next_body, inertia):
        with wp.ScopedDevice(device):
            return solver.advance(prev, body, next_body, inertia, iterations)

    name = f'{device.name} (CUDA) + CPU network' if device.is_cuda else 'CPU'
    return advance, name
