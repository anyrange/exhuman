"""Build a local reference head from the verified SAFE-Hair and USC-HairSalon inputs."""
import contextlib
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile


class TemplateError(Exception):
    """Messages safe to display in the editor."""


def report(message, stage='template'):
    print(json.dumps(dict(stage=stage, message=message)), file=sys.__stdout__, flush=True)


def build_mesh(builder):
    import numpy as np
    import torch
    import trimesh

    if not trimesh.ray.has_embree:
        raise TemplateError('The Embree geometry library could not be loaded.')
    torch.set_num_threads(4)
    closest = trimesh.proximity.closest_point

    # The upstream builder queries more than 600k surface points at once.
    # Preserve its sample order and resolution while bounding peak memory.
    def batched(mesh, points):
        surface = 'head' if len(mesh.faces) < 20000 else 'neck'
        batches = []
        for start in range(0, len(points), 8192):
            if start % 65536 == 0:
                report(f'Building the {surface} surface · {100 * start // len(points)}%')
            batches.append(closest(mesh, points[start:start+8192]))
        return tuple(np.concatenate(part) for part in zip(*batches))

    # This process runs once for setup. Keep the builder's own log off the
    # JSON channel used by Companion to display progress and errors.
    trimesh.proximity.closest_point = batched
    sys.argv = [str(builder), '--head', 'head_model.obj', '--roots_from', '.',
                '--out', 'usc_template.npz']
    report('Mapping scalp roots to the reference head')
    with contextlib.redirect_stdout(sys.stderr):
        runpy.run_path(str(builder), run_name='__main__')

    with np.load('usc_template.npz', allow_pickle=False) as data:
        expected = {'vertices': (6918, 3), 'faces': (13832, 3),
                    'root_layout': (10000, 3), 'mask_lut': (512, 512),
                    'pos_lut': (512, 512, 3), 'nrm_lut': (512, 512, 3),
                    'sdf': (253, 307, 235)}
        if (any(data[key].shape != shape for key, shape in expected.items())
                or not 0.65 < data['mask_lut'].mean() < 0.71
                or not all(np.isfinite(data[key]).all() for key in data.files)):
            raise TemplateError('The generated scalp or collision geometry failed validation.')
        return trimesh.Trimesh(data['vertices'], data['faces'], process=False)


def build_landmarks(mesh):
    import numpy as np
    from safe_hair.wild import Landmarker, STABLE, template_landmarks

    report('Finding reference landmarks')
    with contextlib.closing(Landmarker('face_landmarker.task')) as detector:
        points, valid = template_landmarks(mesh, detector, size=512)
    if (points.shape != (478, 3) or valid.shape != (478,)
            or not valid[STABLE].all() or not np.isfinite(points).all()):
        raise TemplateError('The reference head is missing required face landmarks.')
    np.savez('usc_template_landmarks.npz', lm3d=points, ok=valid)


def build(home):
    assets = home / 'assets'
    builder = home / 'model/source/SAFE-Hair/scripts/build_template.py'
    # All network activity belongs to the installer with its pinned hashes.
    def offline(event, _args):
        if event in ('socket.connect', 'socket.getaddrinfo'):
            raise TemplateError('Building the reference head must run offline.')
    sys.addaudithook(offline)
    # MediaPipe imports Matplotlib. No windowing system or desktop font scan
    # is needed to find landmarks on the locally rendered reference head.
    os.environ.update(MPLBACKEND='Agg', MPL_IGNORE_SYSTEM_FONTS='1',
                      OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='4',
                      MKL_NUM_THREADS='4', VECLIB_MAXIMUM_THREADS='4',
                      HOME=str(Path.cwd()), USERPROFILE=str(Path.cwd()))
    for key in ('MPLCONFIGDIR', 'XDG_CACHE_HOME', 'TORCH_HOME'):
        os.environ[key] = str(Path.cwd() / key)

    report('Loading geometry tools for the reference head')
    # The builder recursively reads all .data files. Give it only the two
    # verified styles covering all 10,000 roots. Relative names also keep
    # shell wildcard characters and Unicode user paths out of native readers.
    with tempfile.TemporaryDirectory(dir=Path.cwd(), prefix='.template-') as stage:
        with contextlib.chdir(stage):
            for name in ('head_model.obj', 'strands00001.data', 'strands00002.data'):
                shutil.copyfile(home / 'template/raw' / name, name)
            shutil.copyfile(assets / 'face_landmarker.task', 'face_landmarker.task')
            build_landmarks(build_mesh(builder))
            for name in ('usc_template.npz', 'usc_template_landmarks.npz'):
                os.replace(name, assets / name)
    report('Reference head and landmarks ready', 'ready')


if __name__ == '__main__':
    try:
        build(Path(sys.argv[1]).resolve())
    except Exception as error:
        print(repr(error), file=sys.stderr)
        if isinstance(error, ImportError):
            message = 'A geometry dependency could not load. Run hair setup again.'
        elif isinstance(error, FileNotFoundError):
            message = 'A reference head file is missing. Run hair setup again.'
        elif isinstance(error, OSError):
            message = 'Could not save the reference head. Check disk space and permissions.'
        elif isinstance(error, TemplateError):
            message = str(error)
        else:
            message = 'Could not build the reference head. Run hair setup again.'
        report(message, 'error')
        sys.exit(2)
