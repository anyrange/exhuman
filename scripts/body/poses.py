"""Author static pose controls from direction targets. Rig lengths remain free."""

import json
import os
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation

data = np.load(Path(os.environ["MHR_ASSETS_DEST"]) / "assets/rig.npz")
pre = Rotation.from_quat(data["joint_prerotations"]).as_matrix()
A = data["parameter_transform"][:, :204]
base = data["joint_offsets"]
parents = data["joint_parents"]
limits = dict(
    zip(data["limit_parameter_index"], zip(data["limit_min"], data["limit_max"]))
)


def fk(pp):
    t = (A @ pp).reshape(127, 7)
    pos = base + t[:, :3]
    rot = pre @ Rotation.from_euler("xyz", t[:, 3:6]).as_matrix()
    for j in range(1, 127):
        p = parents[j]
        pos[j] = pos[p] + rot[p] @ pos[j]
        rot[j] = rot[p] @ rot[j]
    return pos, rot


def unit(x):
    return x / np.linalg.norm(x)


def fit(upper, lower, palm, thumb, ref):
    b = np.zeros(204)

    def err(x):
        b[31:40] = x
        b[41:50] = x
        j, _r = fk(b)
        return np.r_[
            (unit(j[76] - j[75]) - unit(upper)) * 16,
            (unit(j[78] - j[76]) - unit(lower)) * 15,
            (unit(j[91] - j[78]) - unit(palm)) * 10,
            (unit(j[92] - j[80]) - unit(thumb)) * 5,
            np.array([2, 2, 1, 1, 1, 1, 0.65, 0.85, 0.85]) * (x - ref),
        ]

    lo, hi = np.array([limits[q] for q in range(31, 40)]).T
    x = least_squares(
        err, np.clip(ref, lo, hi), bounds=(lo, hi), ftol=1e-6, max_nfev=120
    )
    j, _r = fk(b)
    print(
        f"cost {x.cost:.2f}",
        np.round(x.x, 3),
        "elb/wrist/hand",
        j[[76, 78, 91]].round(1).tolist(),
    )
    return x.x.round(5).tolist()


def legs(upper, lower, ref, foot_yaw=0):
    b = np.zeros(204)

    def err(x):
        b[59:68] = x
        j, r = fk(b)
        return np.r_[
            (unit(j[3] - j[2]) - unit(upper)) * 25,
            (unit(j[4] - j[3]) - unit(lower)) * 25,
            (r[8] - Rotation.from_euler("y", foot_yaw).as_matrix() @ rot[8]).flatten()
            * 12,
            (r[6] - Rotation.from_euler("y", foot_yaw).as_matrix() @ rot[6]).flatten()
            * 10,
            (x - ref),
        ]

    lo, hi = np.array([limits[q] for q in range(59, 68)]).T
    lo[7] = -1e-8
    hi[7] = 1e-8
    x = least_squares(
        err, np.clip(ref, lo, hi), bounds=(lo, hi), ftol=1e-6, max_nfev=150
    )
    j, _r = fk(b)
    print(
        f"cost {x.cost:.2f}",
        np.round(x.x, 3),
        "hip/knee/ankle/ball",
        j[[2, 3, 4, 8]].round(2).tolist(),
    )
    return x.x.round(5).tolist()


if __name__ == "__main__":
    pos, rot = fk(np.zeros(204))
    out = {}
    out["a"] = fit(
        [0.48, -1, -0.02],
        [0.56, -1, 0.22],
        [0.4, -1, 0.14],
        [0.02, 0.1, 1],
        [0, 0, -0.25, -0.25, -0.25, -0.36, -0.25, 0, 0],
    )
    out["t"] = fit(
        [1, 0, 0],
        [1, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
        [0.08, 0.15, 0, 0.6, 0.22, -0.43, -0.6, 0.05, 0],
    )
    out["relaxed"] = fit(
        [0.2, -1, -0.08],
        [0.135, -1, 0.25],
        [-0.03, -1, 0.14],
        [0.06, 0.2, 1],
        [0, -0.02, -0.5, -0.5, -0.4, -0.16, -0.15, 0, 0],
    )
    out["reach"] = fit(
        [0.39, 1, 0.21],
        [0.12, 1, 0.15],
        [0.38, 1, 0.36],
        [0, -0.2, 1],
        [0.25, 0.25, 0.2, 0.8, 1.65, -0.22, -0.85, 0, 0],
    )
    out["forward"] = fit(
        [0.21, -1, 0.8],
        [0.08, 0.3, 1],
        [0.12, 0.26, 1],
        [-0.95, 0, 0.1],
        [0.22, -0.05, -0.22, -0.35, 0.56, 0.77, -1, 0, 0],
    )
    out["backward"] = fit(
        [0.26, -1, -0.83],
        [0.18, -1, 0.1],
        [0.18, -1, 0.05],
        [0, 0.1, 1],
        [0, -0.05, -0.7, -0.26, -0.87, 0.34, -0.2, 0, 0],
    )
    out["squat"] = fit(
        [0.23, -0.3, 1],
        [0.07, 0.46, 1],
        [0.1, 0.24, 1],
        [-0.97, 0, 0],
        [0.24, 0, -0.23, -0.15, 0.73, 0.57, -1, 0, 0],
    )
    out["narrow"] = legs(
        [0.024, -1, 0.02],
        [0.024, -1, -0.05],
        [0.06, 0.1, -0.07, 0.02, 0.02, -0.02, -0.09, 0, 0],
        -0.06,
    )
    out["side"] = legs(
        [0.1, -1, 0.05],
        [0.15, -1, 0.02],
        [0.05, 0, -0.12, 0.04, 0.05, -0.01, 0, 0, 0],
        0.05,
    )
    out["low"] = legs(
        [0.24, -0.59, 0.79],
        [-0.035, -0.95, -0.32],
        [0.02, -0.15, -1.05, 1.22, 0.03, -0.32, 0, 0, 0],
        0.05,
    )
    out["ahead"] = legs(
        [0, -0.86, 0.49],
        [0.02, -0.94, 0.29],
        [0.03, 0.1, -0.53, 0.15, 0.04, 0.18, -0.1, 0, 0],
        -0.05,
    )
    out["behind"] = legs(
        [0.07, -0.95, -0.25],
        [0.04, -0.7, -0.77],
        [0, 0.05, 0.24, 0.49, 0.04, -0.75, -0.06, 0, 0],
        0.04,
    )
    out["soft"] = legs(
        [0.025, -1, 0.22],
        [0.19, -1, -0.16],
        [0, 0.07, -0.29, 0.4, 0, -0.16, 0, 0, 0],
        0.17,
    )
    target = Path(__file__).resolve().parents[2] / "src/body/pose-data.js"
    target.write_text(
        "// Direction-matched MHR angles in radians. See scripts/body/poses.py.\nexport const angles="
        + json.dumps(out, indent=2)
        + "\n"
    )
