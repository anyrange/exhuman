"""Run with the companion core venv, PYTHONPATH=<source>:<metal/src>."""
import base64
import json
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np
import warp as wp

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts' / 'cloth-bake'
sys.path.insert(0, str(SCRIPTS))
from garment_portable import Pairs, pleats


def encode(a):
    return base64.b64encode(np.asarray(a, '<f4').tobytes()).decode()


def fixture(count):
    # A square pinned along the top, driven through a loop without any project assets.
    cloth = np.array([[0, .1, 0], [.05, .1, 0], [0, .05, 0], [.05, .05, 0]])
    body = np.array([[-1, -1, -1], [1, -1, -1], [0, 1, -1], [0, 0, -.1]])
    dx = np.sin(2*np.pi*np.arange(count)/count)[:, None, None] * [.01, 0, 0]
    return dict(count=count, positions=encode(cloth), pins=[0, 1], targets=encode(cloth[:2]+dx),
                indices=[0, 2, 1, 1, 2, 3], body=encode(body+dx),
                bodyIndices=[0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3],
                fabric=[250, 1, 1, 1]*4, folds=[[0, 3, 1, 2, .12, .6]], tacks=[[2, 3, .05, 1]])


def command(*args, data=None):
    return subprocess.run([sys.executable, '-B', str(SCRIPTS / 'garment.py'), *args],
                          input=json.dumps(data), text=True, capture_output=True, timeout=120)


class GarmentTests(unittest.TestCase):
    def test_probe_uses_requested_device_or_fails(self):
        for backend in ('cpu', 'cuda'):
            result = command('--backend', backend, '--probe')
            if backend == 'cuda' and not wp.get_cuda_devices():
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, '')
                continue
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['backend'], backend)

    def test_still_and_dynamic_protocol(self):
        for count in (1, 50):
            data = fixture(count)
            result = command('--backend', 'cpu', data=data)
            self.assertEqual(result.returncode, 0, result.stderr)
            *progress, reply = map(json.loads, result.stdout.splitlines())
            values = [p['progress'] for p in progress]
            self.assertEqual(values, sorted(values))
            self.assertEqual(values[0], 0)
            self.assertEqual(reply['stats']['backend'], 'cpu')
            if count == 50:
                self.assertEqual(values[-1], 1)
                self.assertEqual(reply['stats']['steps'], 1620)
            else:
                self.assertGreaterEqual(reply['stats']['steps'], 150)
                self.assertLessEqual(reply['stats']['steps'], 600)
            points = np.frombuffer(base64.b64decode(reply['result']), '<f4').reshape(count, 4, 3)
            targets = np.frombuffer(base64.b64decode(data['targets']), '<f4').reshape(count, 2, 3)
            self.assertTrue(np.isfinite(points).all())
            np.testing.assert_allclose(points[:, :2], targets, atol=1.e-7)
            self.assertGreater(np.max(np.abs(points[:, 2:, 1] - .05)), 1.e-6)

    def test_contact_search_grows_buffers_without_losing_pairs(self):
        # Three non-incident layers. Every vertex sees both opposing faces.
        with wp.ScopedDevice('cpu'):
            positions = np.array([[0, 0, 0], [.05, 0, 0], [0, .05, 0]], np.float32)
            layers = np.vstack([positions + np.array([0, 0, k*.003], np.float32) for k in range(3)])
            faces = wp.array(np.arange(9, dtype=np.int32).reshape(3, 3))
            pairs = Pairs(faces, 9)
            pairs.detect(wp.array(layers, dtype=wp.vec3))
            self.assertEqual(pairs.size, 18)
            actual = set(zip(*(v.numpy() for v in pairs.rows)))
            self.assertEqual(actual, {(i, j) for i in range(9) for j in range(3) if i//3 != j})
            layers[3:6, 2] = .03
            pairs.detect(wp.array(layers, dtype=wp.vec3))
            self.assertEqual(pairs.size, 6)

    def test_fold_and_stitch_gradients(self):
        p = np.array([[.028, .009, .011], [-.021, .019, -.002],
                      [0, 0, 0], [.002, .024, -.004]], np.float32)
        k = .006*.85**2*np.linalg.norm(p[3]-p[2])
        with wp.ScopedDevice('cpu'):
            grad = wp.zeros(4, wp.vec3)
            for ids, coeff in [([0, 1, 2, 3], [1.6, k]), ([0, 1], [.049, 1.75])]:
                wp.launch(pleats, 1, inputs=[wp.array(p, dtype=wp.vec3),
                          wp.array([ids], dtype=int), wp.array([coeff], dtype=float), grad])

        def energy(points):
            a, b, c, d = points
            axis = (d-c)/np.linalg.norm(d-c)
            first, second = np.cross(c-a, d-a), np.cross(d-b, c-b)
            angle = np.arctan2(axis @ np.cross(first, second), first @ second)
            return .5*k*(angle-1.6)**2 + .5*1.75*(np.linalg.norm(a-b)-.049)**2

        expected = np.empty_like(p)
        for index in np.ndindex(p.shape):
            delta = np.zeros_like(p, dtype=float)
            delta[index] = 1.e-7
            expected[index] = (energy(p+delta)-energy(p-delta))/2.e-7
        np.testing.assert_allclose(grad.numpy(), expected, atol=2.e-6, rtol=.001)


if __name__ == '__main__':
    unittest.main()
