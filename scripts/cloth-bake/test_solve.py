"""Run with the cloth-bake venv and PYTHONPATH pointing to its source checkout."""
import unittest

import numpy as np

from body import Body, mesh
from solve import solve, panel_proxy, transfer, transfer_weights


class BakeTest(unittest.TestCase):
    def test_triangle_crosses_despite_vertex_clearance(self):
        body = Body([-.02, 0, -.02, 0, .1, 0, .02, 0, -.02], [0, 1, 2])
        p, f = mesh([-.1, .02, -.1, .1, .02, -.1, 0, .02, .1], [0, 1, 2])
        self.assertTrue((body.closest(p)[0] > .01).all())
        self.assertEqual(body.crossings(p, f).tolist(), [0])
        p[:, 1] = .11
        self.assertEqual(len(body.crossings(p, f)), 0)

    def test_moving_body_updates_collision_queries(self):
        rest = np.array([[-.02, 0, -.02], [0, .1, 0], [.02, 0, -.02]], dtype='f4')
        body = Body(rest.ravel(), [0, 1, 2])
        p, f = mesh([-.1, .02, -.1, .1, .02, -.1, 0, .02, .1], [0, 1, 2])
        body.refit(rest + [0, .2, 0])
        self.assertEqual(len(body.crossings(p, f)), 0)
        with self.assertRaises(ValueError):
            body.refit(rest[:2])
        body.refit(rest)
        self.assertEqual(body.crossings(p, f).tolist(), [0])

    def test_parallel_contacts_match_single_queries_including_last_partial_block(self):
        body = Body([-.02, 0, -.02, 0, .1, 0, .02, 0, -.02], [0, 1, 2])
        points = np.random.default_rng(9).uniform(-.05, .05, (1700, 3)).astype('f4')
        groups = [body.closest(group) for group in np.array_split(points, 5)]
        for column, result in enumerate(body.closest(points)):
            np.testing.assert_array_equal(result, np.concatenate([group[column] for group in groups]))

    def test_reused_transfer_weights_match_fresh_projection(self):
        rng = np.random.default_rng(4)
        p = rng.random((4101, 3), dtype='f4')
        rest = rng.random((50, 3), dtype='f4')
        stencil = list(transfer_weights(p, rest))
        for _ in range(2):
            change = rng.random(rest.shape, dtype='f4')
            np.testing.assert_array_equal(transfer(p, rest, change, stencil), transfer(p, rest, change))

    def test_invalid_topology(self):
        with self.assertRaises(ValueError):
            mesh([0.] * 9, [0, 1, 3])

    def test_knit_armhole_shares_edges_with_both_sleeve_halves(self):
        # Same topology as the knit, with the sleeve and the two faces
        # meeting along a straight seam. Independent sampling leaves cracks.
        panels = []
        regions = {}
        def add(name, grid):
            base = sum(len(p) for p in panels)
            panels.append(grid.reshape(-1, 3))
            ids = base + np.arange(grid.shape[0]*grid.shape[1]).reshape(grid.shape[:2])
            a, b = ids[:-1, :-1].ravel(), ids[1:, :-1].ravel()
            faces = np.array([[a, a+1, b+1], [a, b+1, b]]).transpose(0, 2, 1)
            regions.setdefault(name, []).extend(faces.reshape(-1, 3))
            panels.append(np.zeros((1, 3)))  # trim separates grid indices

        y, x = np.mgrid[-15:41, -112:1]
        for side in (-1, 1):
            add('bodice', np.stack([x*.004, y*.005,
                side*np.maximum(y, 0)*(40-y)*.0002], axis=-1))
        x, u = np.mgrid[0:63, -40:41]
        y = 40-np.abs(u)
        add('sleeves', np.stack([x*.006, y*.005, np.sign(u)*y*(40-y)*.0002], axis=-1))
        # The folded binding extends past the last sleeve row and returns
        # along the inside. Only its outer face should take part in contact.
        x, u = np.mgrid[0:16, -40:41]
        y = 40-np.abs(u)
        add('cuffs', np.stack([.372+np.minimum(x, 15-x)*.006, y*.005,
                               np.sign(u)*y*(40-y)*.0002], axis=-1))
        # 256 closed stations, with twenty points around each folded section.
        u, v = np.mgrid[0:257, 0:20]
        a = u * np.pi / 128
        add('neckline', np.stack([.16*np.cos(a), .3 + v*.006, .12*np.sin(a)], axis=-1))
        q, f, zones, _ = panel_proxy(np.vstack(panels).astype('f4'),
                                     {k: np.array(v) for k, v in regions.items()}, knit=True)
        self.assertGreater(np.count_nonzero(zones == 3), 100)
        self.assertTrue(np.any((zones[f] == 3).all(axis=1)))
        self.assertGreater(np.count_nonzero(zones == 2), 10)
        self.assertAlmostEqual(float(q[zones == 2, 0].max()), .414, places=5)
        # Every edge on the join should belong to a bodice AND a sleeve face.
        edges = np.stack([f, np.roll(f, 1, axis=1)], axis=-1).reshape(-1, 2)
        seam = edges[np.all(q[edges, 0] == 0., axis=1) & np.all(q[edges, 1] >= 0., axis=1)]
        _, counts = np.unique(np.sort(seam, axis=1), axis=0, return_counts=True)
        self.assertGreater(len(counts), 8)
        self.assertTrue(np.all(counts == 2), counts)

    def test_gravity_and_pin(self):
        # Two cloth squares on the same horizontal plane, one pinned corner.
        y = .011
        p = [[offset+i*.02, y, j*.02]
             for offset in (-.19, .04) for j in range(8) for i in range(8)]
        triangles = []
        for k in (0, 64):
            for j in range(7):
                for i in range(7):
                    a = k + 8*j + i
                    triangles.extend([a, a+8, a+9, a, a+9, a+1])
        count = len(triangles)//2
        cloth = dict(weight=160, warp=85, weft=72, shear=30, bend=25,
                     friction=45, damping=40, thickness=2, selfCollision=True)
        job = dict(type='jacket', positions=np.ravel(p).tolist(), indices=triangles,
                   groups=[dict(name='bodice', start=0, count=count),
                           dict(name='sleeves', start=count, count=count)],
                   bodyPositions=[-1, 0, -1, 0, 0, 1, 1, 0, -1],
                   bodyIndices=[0, 1, 2], pins=[0],
                   physical=dict(bodice=cloth, sleeves=cloth))
        output = solve(job)
        q = np.reshape(output['positions'], (-1, 3))
        np.testing.assert_allclose(q[0], p[0], atol=1.e-7)
        self.assertLess(np.median(q[:, 1]), y-.002)
        self.assertGreater(np.min(q[:, 1]), .002)
        self.assertEqual(output['stats']['crossings'], 0)


if __name__ == '__main__':
    unittest.main()
