"""Offline tests for optional portrait colors, using only generated numeric fields."""
import contextlib
import importlib.util
import io
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

script = Path(__file__).resolve().parents[2] / 'scripts' / 'hair-studio' / 'safe-hair.py'
spec = importlib.util.spec_from_file_location('worker', script)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


def project(points):
    return points[..., :2] + 256, points[..., 2] + 1000


def linear(color):
    return ((np.array(color, dtype=np.float32) / 255 + .055) / 1.055) ** 2.4


def fixture(*, steps=64, mode='', noise=0, step=5):
    # Front layer with two opposing sweeps and two concealed layers.
    idx = np.arange(1536)
    def start(y):
        return 13 + 9 * np.sin(y * .071)

    row = idx % 256 + 128
    sign = np.where((idx // 256) % 2, 1, -1)
    points = np.empty((len(idx), steps, 3), np.float32)
    points[..., 0] = sign[:, None] * (start(row)[:, None] + np.arange(steps) * step)
    points[..., 1] = row[:, None] - 256
    points[..., 2] = (idx // 512 * 8)[:, None]
    visible = np.full(len(idx), .39, np.float32)
    y, x = np.mgrid[:512, :512].astype(np.float32)
    arc = abs(x - 256) - start(y)
    mask = (y >= 128) & (y <= 384) & (abs(x - 256) < 210)
    onset = 18 + np.where(x < 256, -4, 4) + 2 * np.cos(y * .21)
    if mode == 'side':
        mask &= x > 256
    if mode == 'cropped':
        mask &= arc > 16
    if mode == 'hidden':
        visible[:512] = 0
    body, root = linear([229, 207, 190]), linear([51, 38, 27])
    if mode == 'uniform':
        root = body
    if mode == 'neutral':
        root = .035 * body
    if mode == 'cast':
        root = body * [.069, .05, .036]
        onset = 30 - start(y)  # A colored shadow at a fixed horizontal position.
    if mode in ('', 'lit', 'transient'):
        band = (y % 32 < 7) & (arc < (100 if mode == 'transient' else 200))
        body = np.where(band[..., None], linear([136, 102, 72]), body)
    u = np.clip((arc - onset) / 24, 0, 1)
    blend = (u * u * (3 - 2 * u))[..., None]
    radiance = np.exp(np.log(root) * (1 - blend) + np.log(body) * blend)
    if mode == 'lit':
        radiance *= np.where((x < 256)[..., None], [.6, .72, .82], [1., .9, .85])
        radiance[abs(y % 30 - 5) < 3] = 1.3
    if mode == 'shadow':
        radiance[y % 32 < 7] *= [.28, .20, .14]  # Shadows cover both roots and lengths.
    frame = 255 * np.where(radiance < .0031308, radiance * 12.92, 1.055 * radiance ** (1 / 2.4) - .055)
    if noise:
        frame += np.random.default_rng(1219).normal(size=frame.shape) * noise
    return points, np.rint(frame).clip(0, 255).astype(np.uint8), mask, visible, project


class PortraitPigment(unittest.TestCase):
    def test_recovery_under_clipped_highlights_tinted_key_and_noise(self):
        for steps, mode, noise, step in [(64, '', 0, 5), (48, 'lit', 3, 5), (48, '', 0, 12)]:
            with self.subTest(steps=steps, mode=mode, spacing=step):
                inputs = fixture(steps=steps, mode=mode, noise=noise, step=step)
                data = worker.estimate_pigment(*inputs)
                magic, base, root, accent, n, length, feather = struct.unpack_from('<4IHBB', data)
                self.assertEqual((magic, n, len(data)), (0x31474950, 1536, 20 + 2 * 1536))
                if not noise:
                    self.assertEqual((base, root), (0xe5cfbe, 0x33261b))
                self.assertNotEqual(accent, 0)
                self.assertLessEqual(abs(length - 18), 2)
                self.assertLessEqual(abs(feather - 24), 3)
                rows = np.frombuffer(data, np.uint8, offset=20).reshape(n, 2)
                self.assertFalse(rows[512:].any())
                self.assertGreater((rows[:, 0] > 0).sum(), 260)
                bright = rows[:, 0] > 0
                self.assertEqual(length, round(float(rows[bright, 0].mean())))
                self.assertLess(np.median(rows[:256, 0][bright[:256]]), length)
                self.assertGreater(np.median(rows[256:512, 0][bright[256:512]]), length)
                truth = np.arange(n) % 32 < 7
                self.assertGreater((rows[truth, 1] > 1).sum(), 70)
                self.assertFalse((rows[~truth, 1] > 1).any())

    def test_coincident_projections_cannot_inflate_votes(self):
        points, *rest = fixture()
        points[..., 2] = 0
        data = worker.estimate_pigment(points, *rest)
        self.assertFalse(any(data[20 + 2 * 512:]))
        points[:] = points[np.arange(len(points)) % 20]
        self.assertIsNone(worker.estimate_pigment(points, *rest))

    def test_no_cues_for_flat_shadow_cropped_hidden_or_unilateral_evidence(self):
        for mode in ['uniform', 'neutral', 'cast', 'side', 'cropped', 'hidden']:
            with self.subTest(mode=mode):
                self.assertIsNone(worker.estimate_pigment(*fixture(mode=mode)))

    def test_short_streaks_and_shaded_locks_are_not_lowlight_paint(self):
        for mode in ['transient', 'shadow']:
            with self.subTest(mode=mode):
                data = worker.estimate_pigment(*fixture(mode=mode))
                self.assertEqual(struct.unpack_from('<I', data, 12)[0], 0)
                self.assertFalse(any(data[21::2]))

    def test_bad_metadata_and_camera_fail_closed(self):
        points, frame, mask, visible, _ = fixture()
        clipped = frame.copy()
        clipped[..., 2] = 0
        for i, value in [(1, clipped), (0, points[:, :23]), (1, frame.astype(float)), (1, frame[:, :-1]),
                         (2, mask[:-1]), (2, mask.astype(float)), (3, visible[1:]), (3, visible * 3),
                         (3, np.zeros_like(visible)), (3, np.full_like(visible, np.nan)),
                         (4, lambda p: (p, p)), (4, lambda p: (p[..., :2], p[..., 2] * 0))]:
            args = [points, frame, mask, visible, project]
            args[i] = value
            self.assertIsNone(worker.estimate_pigment(*args))
        # Failed optional sampling must not disclose a path or fail a solve.
        def fail(_):
            raise RuntimeError('private details')
        source = SimpleNamespace(cpu=lambda: SimpleNamespace(numpy=lambda: visible))
        messages = io.StringIO()
        camera = SimpleNamespace(project=fail)
        with patch.dict(sys.modules, torch=SimpleNamespace(from_numpy=fail)), contextlib.redirect_stderr(messages):
            for fraction in [None, {}, source]:
                self.assertIsNone(worker.optional_pigment(points, frame, mask, fraction, camera))
        self.assertIn('RuntimeError', messages.getvalue())
        self.assertNotIn('private details', messages.getvalue())

    def test_suffix_is_optional_and_source_order_is_unchanged(self):
        values = fixture()
        points = values[0]
        pigments = worker.estimate_pigment(*values)
        ids = np.arange(len(points), dtype=np.uint32)[::-1]
        with tempfile.TemporaryDirectory() as tmp, patch.object(worker, 'report'):
            path = Path(tmp) / 'strands.bin'
            worker.export(path.parent, points, ids, 'abcde1', -37)
            plain = path.read_bytes()
            self.assertEqual(len(plain), 16 + ids.nbytes + points.nbytes)
            self.assertEqual(plain[:16], struct.pack('<4I', len(points), 64, 0xabcde1, 0x31464853))
            worker.export(path.parent, points, ids, 'abcde1', -37, pigments)
            self.assertEqual(path.read_bytes(), plain + pigments)


if __name__ == '__main__':
    unittest.main()
