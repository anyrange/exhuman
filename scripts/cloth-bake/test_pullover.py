"""Synthetic topology and contact checks. Uses the cloth-bake environment."""
import unittest

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from body import Body
from pullover import Pullover, Supports


def fixture(kind):
    # Build synthetic index buffers only. Independently scattered stations
    # ensure the proxy is sewn from known edges even after a local pull.
    groups = {}
    offset = 0

    def grid(key, rows, cols):
        nonlocal offset
        ids = offset + np.arange(rows*cols).reshape(rows, cols)
        offset += ids.size
        a, b = ids[:-1, :-1].ravel(), ids[1:, :-1].ravel()
        groups.setdefault(key, []).extend([np.c_[a, a+1, b+1], np.c_[a, b+1, b]])

    if kind == 'knitCrew':
        for _ in range(2):
            grid('neck', 13, 45)
            grid('welt', 13, 161)
            grid('body', 99, 161)
        for _ in range(2):
            grid('cuffs', 13, 77)
            grid('sleeves', 88, 77)
    else:
        for _ in range(4):
            grid('body', 91, 45)
            grid('ribbing', 11, 45)
            grid('sleeves', 105, 33)
            grid('ribbing', 11, 33)
        grid('ribbing', 2, 8)  # decorative tape, never welded into a cuff
        for _ in range(2):
            grid('hood', 53, 35)
            grid('hood', 3, 12)
            grid('stitching', 2, 8)
    p = np.random.default_rng(7).random((offset, 3), dtype='f4')
    return p, {key: np.vstack(faces) for key, faces in groups.items()}


def components(n, edges):
    graph = coo_matrix((np.ones(len(edges)), edges.T), shape=(n, n))
    return connected_components(graph, directed=False)[0]


class PulloverTest(unittest.TestCase):
    def test_single_oriented_surface_with_two_cuffs_hem_and_neck(self):
        for kind in ('knitCrew', 'hoodie'):
            with self.subTest(kind=kind):
                p, regions = fixture(kind)
                pattern = Pullover(kind, p, regions)
                q, f, zones, _ = pattern.proxy()
                np.testing.assert_array_equal(q, p[pattern.ids])
                self.assertEqual(set(zones), set(range(len(pattern.materials))))
                self.assertTrue((pattern.support() > 0).all())
                edges = np.stack([f, np.roll(f, 1, axis=1)], axis=-1).reshape(-1, 2)
                # Shared edges have opposite directions or adjacent patches
                # exert inverted bending forces along the armscye.
                self.assertEqual(len(np.unique(edges, axis=0)), len(edges))
                self.assertEqual(components(len(q), edges), 1)
                edges, count = np.unique(np.sort(edges, axis=1), axis=0, return_counts=True)
                ids, border = np.unique(edges[count == 1], return_inverse=True)
                self.assertTrue((np.bincount(border.ravel()) == 2).all())
                self.assertEqual(components(len(ids), border.reshape(-1, 2)), 4)

    def test_reject_recuts_instead_of_sewing_wrong_ids(self):
        p, regions = fixture('knitCrew')
        faces = regions['body']
        regions['body'] = faces[(faces != faces.min()).all(axis=1)]
        with self.assertRaisesRegex(ValueError, 'body pullover grid'):
            Pullover('knitCrew', p, regions)

    def test_underarm_pin_holds_the_join_across_three_panels(self):
        p, regions = fixture('knitCrew')
        pattern = Pullover('knitCrew', p, regions)
        b = np.unique(regions['body']).reshape(2, 99, 161)
        s = np.unique(regions['sleeves']).reshape(2, 88, 77)
        pinned = pattern.pins([b[0, 60, 0]])
        self.assertTrue(pinned[b[:, 60, 0]].all())
        self.assertTrue(pinned[s[0, 0, [0, -1]]].all())
        self.assertEqual(pinned.sum(), 4)

    def test_loaded_knit_spans_the_front_and_lets_the_shoulders_settle(self):
        p, regions = fixture('knitCrew')
        pattern = Pullover('knitCrew', p, regions)
        b = np.unique(regions['body']).reshape(2, 99, 161)
        rates = dict(zip(pattern.ids, pattern.support()))
        self.assertGreater(rates[b[1, 60, 80]], rates[b[0, 60, 80]])
        self.assertGreater(rates[b[1, 0, 80]], rates[b[1, 60, 80]])
        self.assertGreater(rates[b[1, 60, 80]], rates[b[0, -1, 0]])
        rate = pattern.support()
        self.assertGreater(rate[pattern.zones == 2].min(), rate[pattern.zones == 1].max())

    def test_hood_is_attached_at_neck_and_back_but_open_at_front(self):
        p, regions = fixture('hoodie')
        pattern = Pullover('hoodie', p, regions)
        neck = np.unique(regions['body']).reshape(2, 2, 91, 45)[:, 0, -1, :18]
        ids = np.unique(regions['hood']).reshape(2, -1)[:, :53*35].reshape(2, 53, 35)
        seams = pattern.sewn[ids]
        np.testing.assert_array_equal(seams[:, 0, :18], pattern.sewn[neck])
        np.testing.assert_array_equal(seams[0, :, -1], seams[1, :, -1])
        self.assertTrue((seams[0, 1:, 0] != seams[1, 1:, 0]).all())

    def test_contact_sliver_recovers_orientation_after_packing_without_breaking_seam(self):
        p, regions = fixture('knitCrew')
        pattern = Pullover('knitCrew', p, regions)
        b = np.unique(regions['body']).reshape(2, 99, 161)
        a, edge, corner = b[0, 20, 1], b[0, 20, 2], b[0, 60, 0]
        free = pattern.pins([corner])
        p[a], p[edge], p[free] = [0, .004, 0], [.01, .004, 0], [0, .004, .0002]
        q = p.copy()
        q[free, 2] = -.00015
        surface = Body([-1, 0, -1, 0, 0, 1, 1, 0, -1], [0, 1, 2])
        pattern.preserve_faces(p, q, np.array([[a, edge, corner]]), surface,
                               .004, ~free, packed=True)
        packed = p + np.rint((q-p)*100000)/np.float32(100000)
        np.testing.assert_array_equal(packed[~free], p[~free])
        self.assertGreater(packed[corner, 2], 0)
        self.assertTrue((packed[free] == packed[corner]).all())

    def test_sliding_a_fold_rechecks_adjacent_slivers(self):
        p, regions = fixture('knitCrew')
        pattern = Pullover('knitCrew', p, regions)
        b = np.unique(regions['body']).reshape(2, 99, 161)
        corner, strip = b[0, 19, 2], b[0, 20, 1:11]
        p[corner] = [.010, .004, .000675]
        p[strip] = [0, .004, 0]
        p[strip, 2] = np.arange(len(strip)) * .00015
        q = p.copy()
        q[strip[1:-1]] = p[strip[-2:0:-1]]
        fixed = np.ones(len(p), bool)
        fixed[strip[1:-1]] = False
        fan = np.array([[corner, a, c] for a, c in zip(strip, strip[1:])])
        surface = Body([-1, 0, -1, 0, 0, 1, 1, 0, -1], [0, 1, 2])
        pattern.preserve_faces(p, q, fan, surface, .004, fixed)
        a, b, c = q[fan].transpose(1, 0, 2)
        self.assertTrue((np.cross(b-a, c-a)[:, 1] > 0).all())
        np.testing.assert_array_equal(q[fixed], p[fixed])

    def test_interpolation_preserves_a_turning_underarm_seam(self):
        p, regions = fixture('knitCrew')
        pattern = Pullover('knitCrew', p, regions)
        b = np.unique(regions['body']).reshape(2, 99, 161)
        a, edge = b[0, 20, 1:3]
        seam = np.flatnonzero(pattern.pins([b[0, 60, 0]]))
        faces = np.array([[a, edge, corner] for corner in seam])
        p[a], p[edge] = [0, 0, 0], [.01, 0, 0]
        source = np.stack([p, p])
        source[0, seam] = [.005, .0004, 0]
        source[1, seam] = [.005, 0, .0004]
        solved = source.copy()
        solved[0, seam] = [.005, .0002, -.0005]
        solved[1, seam] = [.005, -.0005, .0002]

        def agreement(t):
            def normal(v):
                a, b, c = (v[0] + t*(v[1]-v[0]))[faces].transpose(1, 0, 2)
                return np.cross(b-a, c-a)
            return np.einsum('ij,ij->i', normal(source), normal(solved))

        # Both stored keys are individually valid. Their straight-line
        # interpolation turns inside out as the edge rotates.
        self.assertTrue((agreement(0) > 0).all() and (agreement(1) > 0).all())
        self.assertTrue((agreement(.5) < 0).all())
        original = solved.copy()
        pattern.preserve_motion(source, solved, faces)
        for t in np.linspace(0, 1, 7):
            self.assertTrue((agreement(t) > 0).all())
        self.assertTrue((solved[:, seam] == solved[:, seam[:1]]).all())
        self.assertTrue((solved[:, 0] == original[:, 0]).all())
        self.assertLess(np.linalg.norm(solved-original, axis=2).max(), .0007)

    def test_support_tracks_lower_cloth_and_reports_crossings(self):
        tri = np.array([[-1, 0, -1], [0, 0, 1], [1, 0, -1]], 'f4')
        f = [0, 1, 2]
        key = np.array([0, .01, 0], 'f4')
        stack = Supports(Body(tri.ravel(), f), [dict(indices=f, motion=[tri+key, tri+2*key])],
                         decode=np.asarray)
        points = np.array([[0, .025, 0]], 'f4')
        self.assertAlmostEqual(stack.closest(points)[0][0], .015)
        stack.refit(tri, 0, 1, .5)
        self.assertAlmostEqual(stack.closest(points)[0][0], .010)
        p = np.array([[-.1, .01, 0], [.1, .02, 0], [.1, .01, 0]], 'f4')
        with self.assertRaisesRegex(ValueError, 'lower garment crossings'):
            stack.crossings(p, [f])

    def test_contact_patch_bridges_a_pleat_instead_of_entering_the_slot(self):
        flat = Body([-1, -1, -1, 0, -1, 1, 1, -1, -1], [0, 1, 2])
        folds = np.array([[x, y, z] for z in (-.003, .003)
                          for y in (0., 1.) for x in (0., .2)], 'f4')
        f = [0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7]
        stack = Supports(flat, [dict(positions=folds.ravel(), indices=f)])
        query = np.array([[.2, .5, 0]], 'f4')
        gap, foot, normal = stack.closest(query)
        self.assertLess(gap[0], .001)
        self.assertGreater(normal[0, 0], .8)
        np.testing.assert_allclose(foot + normal*gap[:, None], query, atol=1e-7)


if __name__ == '__main__':
    unittest.main()
