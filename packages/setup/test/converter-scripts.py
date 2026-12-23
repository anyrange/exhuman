"""Checks of the converters' numerical code that need no publisher file.

Run with the folder of packages/setup and the name of a check.
"""
import runpy
import sys

import numpy as np

root, name = sys.argv[1:]
load = lambda converter: runpy.run_path(f'{root}/{converter}/convert.py')


def rejects(work, value):
    try:
        work(value)
    except ValueError:
        return
    raise AssertionError('accepted a value it cannot convert')


def motion():
    """Fixed XYZ composition, signed zeros and continuous rotations."""
    rotations = load('character-motion')['rotations']
    angles = np.zeros((2, 4, 3), dtype=np.float32)
    angles[:, 1] = [90, 90, 0]
    angles[:, 2] = [0, 0, -90]
    angles[:, 3, 0] = [179, -179]
    q = rotations(angles)
    assert np.allclose(q[0, 0], [-2**-.5, 0, 0, 2**-.5])
    assert np.allclose(q[0, 1], [.5, -.5, .5, .5])
    assert np.allclose(q[0, 2], [0, 0, 2**-.5, 2**-.5])
    assert np.all((q[1] * q[0]).sum(axis=-1) > 0)
    assert np.allclose((q * q).sum(axis=-1), 1)
    zero = rotations(np.zeros((1, 2, 3)))[0, 1]
    assert zero.tolist() == [0., 0., 0., 1.]
    assert not np.signbit(zero).any()
    angles[0, 0, 1] = 1
    rejects(rotations, angles)  # an animated root would be lost


def grooms():
    """Tiny fit differences across a float32 midpoint give identical strands and exact roots."""
    fit = load('character-grooms')['fitted_positions']
    roots = np.array([[1.234567, -.987654, 155.55555]], dtype='<f4')
    a = np.float32(.001)
    mid = (float(a) + float(np.nextafter(a, np.float32(1)))) / 2
    samples = np.array([[[1., 2., 3.], [mid, -mid, 0.]]])
    left = samples - 1e-12
    right = samples + 1e-12
    assert left.astype('<f4')[0, 1, 0] != right.astype('<f4')[0, 1, 0]
    x, y = fit(left, roots), fit(right, roots)
    assert x.tobytes() == y.tobytes()
    assert np.array_equal(x[:, 0], roots * .01)
    assert abs(float(x[0, 1, 0]) - mid * .01) < 5e-7
    assert np.all(x[0, 1, :2] != 0)
    assert not np.signbit(x[0, 1, 2])


def head():
    """Rotations, tied UVs and skin projections are the same with every numeric backend."""
    module = load('character-head')
    canonical = module['canonical_rotations']
    rotation = np.array([[1., -1e-16, 0.], [1e-16, 1., 0.], [0., 0., 1.]])
    assert canonical(rotation).tobytes() == np.eye(3).tobytes()
    assert canonical(rotation + 2e-15).tobytes() == canonical(rotation - 2e-15).tobytes()
    assert canonical(rotation + 1e-4).tobytes() != canonical(rotation).tobytes()
    rejects(canonical, np.array([np.nan]))
    uv = np.array([[1, 0], [0, 1], [0, 0], [1, 0], [0, 0], [1, 1]], 'f4')
    for ids in (np.arange(6), np.arange(5, -1, -1)):
        assert module['lash_rows'](ids, uv).tolist() == [[2, 0], [4, 3], [1, 5]]
    region = np.tile(np.array([1e8, 1., -1e8, 1.], 'f4'), (4, 1))
    basis = np.ones((4, 4), 'f4')
    for converter in ('character-rig', 'character-dna'):
        projected = load(converter)['projection_product'](region, basis)
        assert projected.dtype == np.float32 and np.all(projected == 1.)


{'motion': motion, 'grooms': grooms, 'head': head}[name]()
