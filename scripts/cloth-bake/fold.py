"""Full-resolution contact for the rib that turns back over the pullover."""
import numpy as np
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, maximum_filter, gaussian_filter
from scipy.spatial import cKDTree


def neck_grid(regions):
    return np.unique(regions['neckline'])[:257*20].reshape(257, 20)


def close_facing(p, regions, fixed):
    # UV duplicates emitted by sewFacing(). Share the exact panel position
    # after the full-resolution pressure and clearance passes.
    facing = np.unique(regions['neckline'])[257*20:]
    if facing.size:
        width = facing.size // 2
        edge = np.unique(regions['bodice']).reshape(2, -1, 113)[:, -1, -width:].ravel()
        pinned = fixed[facing]
        p[edge[pinned]] = p[facing[pinned]]
        p[facing] = p[edge]


def separate_fold(p, regions, body, margin, fixed):
    # Each of the 256 ribs has a doubled-back inner facing. Sample along
    # that facing, including spans between its much sparser render rows.
    grid = neck_grid(regions)
    ring = p[grid[:-1]]
    inner = ring[:, [0, 18, 17, 16]]
    v = np.linspace(0, 3, 13)
    k = np.minimum(v.astype(int), 2)
    probes = inner[:, k] + (inner[:, k+1]-inner[:, k]) * (v-k)[None, :, None]
    q = probes.reshape(-1, 3)
    ids = np.unique(np.vstack((regions['sleeves'], regions['bodice'])))

    # The elastic binding compresses slack in the panel beneath it. Fade
    # through the width of the seam and leave free sleeve volume alone.
    d = cKDTree(q).query(p[ids], distance_upper_bound=.05)[0]
    near = (d < .05) & ~fixed[ids]
    contact = ids[near]
    w = np.clip((.05-d[near])/.04, 0, 1)
    gap, _, normal = body.closest(p[contact], .12)
    travel = np.clip(gap-margin-.0007, 0, .015) * (w*w*(3-2*w))
    p[contact] -= travel[:, None]*normal

    # Support the entire thickness of a rib on the outer envelope of the
    # panel. Signed distance to the nearest open triangle is ambiguous at
    # the armhole. Use the facing-to-front direction and a rounded kernel.
    axis = gaussian_filter1d(ring[:, 8]-ring[:, 18], 3, axis=0, mode='wrap')
    axis /= np.maximum(1e-6, np.linalg.norm(axis, axis=1)[:, None])
    points = p[ids]
    neighbors = cKDTree(points).query_ball_point(q, .040, return_sorted=False)
    a = np.repeat(np.arange(len(q)), [len(r) for r in neighbors])
    u = points[np.concatenate(neighbors).astype(int)] - q[a]
    height = np.sum(u * axis[a//len(v)], axis=1)
    tangent2 = np.maximum(0, np.sum(u*u, axis=1) - height*height)
    depth = np.full(len(q), -np.inf)
    np.maximum.at(depth, a, height + .0025 - tangent2/.019)
    depth = depth.reshape(len(ring), -1)
    peak = np.maximum(0, depth.max(axis=1))
    support = gaussian_filter1d(maximum_filter1d(peak, 7, mode='wrap'), 2, mode='wrap')

    # Across the exposed arm the fold is sewn down to the sleeve. Let
    # each course turn independently onto the panel instead of propping
    # the whole rib up on the highest point of the deltoid.
    mode = ('wrap', 'nearest')
    seam = maximum_filter(depth, (5, 3), mode=mode)
    seam = np.maximum(seam, support[:, None]-.012)
    seam = gaussian_filter(seam, (2, .9), mode=mode)
    # Corresponding probe locations along each of the 20 render rows.
    t = np.array([0,0,0,0,0,.5,1.5,2.6,4.6,6.6,8.8,10.5,12,12,12,12,12,8,4,0])
    i = np.minimum(t.astype(int), 11)
    fitted = seam[:, i] + (seam[:, i+1]-seam[:, i]) * (t-i)
    # The asymmetric armhole lies around the halfway point of the loop.
    w = np.clip((46-np.abs(np.arange(len(ring))-128))/25, 0, 1)
    delta = support[:, None] + (fitted-support[:, None]) * (w*w*(3-2*w))[:, None]
    p[grid[:-1]] += delta[:, :, None] * axis[:, None]
    p[grid[-1]] = p[grid[0]]
