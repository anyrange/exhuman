"""Convert one verified groom against the neutral Humanoit mesh.

Run by services/Python.ts in a private directory. Native libraries, archives
and character data never come from a browser-supplied path.
"""
import ctypes
import gzip
import hashlib
import json
from pathlib import Path
import struct
import sys

import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree


STRANDS = 20_000
GUIDES = 480
STEPS = 24
SAMPLES = np.linspace(0.0, 1.0, STEPS)
HEAD_VERTICES = 24_049

# Derive only the first compressed buffer from each supported asset.
# Bind offsets, decompressed lengths and digests to the catalog revision.
GEOMETRY = {
    "Hair_M_BobStraight": (28662, 62055974, "dbcbc3360331ac9445dd677d411662b85dce45b8429de478a5b3d99ebd93331b"),
    "Hair_S_Casual": (23166, 32393792, "501525cf2f7a00c352ad71863eb3d0c1c9b4c0e1e559dd7a64d0e1d71a2eb5ed"),
}


def require(condition):
    if not condition:
        raise ValueError("Incompatible character input")


def decoder():
    library = Path("decoder.dll" if sys.platform == "win32" else "decoder").resolve()
    decode = ctypes.CDLL(str(library)).OodleLZ_Decompress
    ptr, size, integer = ctypes.c_void_p, ctypes.c_ssize_t, ctypes.c_int
    decode.argtypes = (ptr, size, ptr, size, integer, integer, integer, ptr,
                       size, ptr, ptr, ptr, size, integer)
    decode.restype = size
    return decode


def geometry(cut, decode):
    start, length, checksum = GEOMETRY[cut]
    data = Path("source.uasset").read_bytes()
    magic, _, method, _, _, shift, blocks, raw, stored = struct.unpack_from(">II4BIQQ", data, start)
    require(magic == 0xB7756362 and method == 3 and shift == 18 and raw == length)
    block_size = 1 << shift
    require(blocks == (length + block_size - 1) // block_size and start + stored <= len(data))
    packed_lengths = struct.unpack_from(f">{blocks}I", data, start + 64)
    cursor = start + 64 + 4 * blocks
    require(cursor + sum(packed_lengths) == start + stored)
    decoded = bytearray()
    for packed in packed_lengths:
        chunk = data[cursor:cursor + packed]
        cursor += packed
        size = min(length - len(decoded), block_size)
        require(0 < packed <= size)
        if packed == size:
            decoded.extend(chunk)
        else:
            buf = ctypes.create_string_buffer(size + 64)
            # Synchronous decode with fuzz safety and checksum checks enabled.
            result = decode(chunk, packed, buf, size, 1, 1, 0, None, 0, None, None, None, 0, 3)
            require(result == size)
            decoded.extend(buf.raw[:size])
    require(hashlib.sha256(decoded).hexdigest() == checksum)
    return decoded


def attributes(data):
    vertices, curves = struct.unpack_from("<II", data)

    def column(name, count, dims=1, dtype="<f4"):
        offset = data.index(name + b"\0") + len(name) + 1
        _, _, rows, _, _, width, repeated = struct.unpack_from("<7I", data, offset)
        require(rows == repeated == count and width == 4 * dims)
        arr = np.frombuffer(data, dtype=dtype, count=count * dims, offset=offset + 28)
        return arr.reshape(count, dims) if dims > 1 else arr

    counts = column(b"vertexcount", curves, dtype="<i4")
    require(counts.sum() == vertices and np.all(counts > 0))
    return (counts, column(b"groom_root_uv", curves, 2), column(b"position", vertices, 3),
            column(b"groom_width", vertices), column(b"groom_guide", curves, dtype="<i4"))


def scalp():
    # FRMA is already required for body editing. Rebuild the exact triangle
    # split used by the renderer, including seams and alternate diagonals.
    with gzip.open("body.bin") as stream:
        buf = stream.read(23_428_561)
    require(len(buf) == 23_428_560 and buf[:4] == b"FRMA")
    header = struct.unpack_from("<I", buf, 4)[0]
    info = json.loads(buf[8:8 + header])
    start = 8 + (header + 3) // 4 * 4

    def array(key):
        fmt, offset, count = info["arrays"][key]
        return np.frombuffer(buf, "<" + fmt, count, start + offset)

    quads = array("quads").reshape(-1, 4)
    flip = array("diagonal") != 0
    triangles = quads[:, [0, 1, 2, 0, 2, 3]]
    triangles[flip, 2] = quads[flip, 3]
    triangles[flip, 3] = quads[flip, 1]
    triangles = triangles.reshape(-1, 3)
    vertices = array("baseIndex")[triangles]
    mask = np.all(vertices < HEAD_VERTICES, axis=1)
    texture = array("uv").reshape(-1, 2)[triangles[mask]].astype(np.float64)
    return array("base").reshape(-1, 3), vertices[mask], texture


def bindings(roots):
    positions, indices, texture = scalp()
    # Test nearby triangles in UV space and choose the largest interior
    # margin. Clamp and normalize at boundaries before quantizing weights.
    _, nearby = cKDTree(texture.mean(axis=1)).query(roots, k=16)
    origin, b, c = texture[nearby].transpose(2, 0, 1, 3)
    u, v, delta = b - origin, c - origin, roots[:, None] - origin

    def area(a, b):
        return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]

    norm = area(u, v) + 1e-15
    s, t = area(delta, v) / norm, area(u, delta) / norm
    barycentric = np.stack((1 - s - t, s, t), axis=-1)
    best = (np.arange(len(roots)), barycentric.min(axis=-1).argmax(axis=1))
    weights = np.maximum(barycentric[best], 0)
    weights /= weights.sum(axis=1, keepdims=True)
    tri = indices[nearby[best]]
    anchors = np.concatenate([tri, np.rint(weights * 65535)], axis=1).astype("<u2")
    xyz = (positions[tri] * weights[..., None]).sum(axis=1).astype("<f4")
    return xyz, anchors


def subsample(rng, roots, short):
    # Preserve even coverage in asset order, then mix so reducing the
    # editor's density control still covers the whole head.
    weights = np.ones(len(roots))
    if short:
        y, z = roots[:, 1], roots[:, 2]
        sides = np.clip((171 - z) / 5, 0, 1)
        back = np.clip((-y - 1) / 3, 0, 1) * np.clip((z - 164) / 5, 0, 1)
        weights = (1 + .85 * sides + 1.55 * back) * (z > 154.3)
    distribution = np.cumsum(weights)
    locations = (np.arange(STRANDS) + rng.random(STRANDS)) * distribution[-1] / STRANDS
    result = np.searchsorted(distribution, locations)
    rng.shuffle(result)
    return result


def fitted_positions(result, destination):
    # RBF fitting is done in centimetres. A tiny solver difference can
    # cross a float32 midpoint and change even a verified hairstyle's hash.
    # Round in float64 to half a micrometre before narrowing or selecting
    # guides. Keep scalp roots at their exact barycentric destinations.
    require(np.isfinite(result).all())
    fitted = np.rint(result * 20_000) / 20_000
    fitted[fitted == 0] = 0  # Canonicalize signed zero.
    fitted[:len(destination), 0] = destination
    return fitted.astype("<f4") * .01


def conform(curves, destination):
    roots = curves[:STRANDS, 0]
    # Choose well-spaced landmarks so the most densely sampled side of
    # the scalp cannot dominate the smooth displacement fit.
    selected = np.empty(135, dtype=int)
    nearest = np.full(STRANDS, np.inf)
    for i in range(len(selected)):
        index = nearest.argmax()
        selected[i] = index
        nearest = np.minimum(nearest, np.sum((roots - roots[index]) ** 2, axis=1))
    transform = RBFInterpolator(roots[selected], destination[selected], smoothing=.6)
    result = transform(curves.reshape(-1, 3)).reshape(curves.shape)
    offset = destination - result[:STRANDS, 0]
    require(np.linalg.norm(offset, axis=1).max() < 1.5)
    fade = np.clip(1 - SAMPLES / .23, 0, 1) ** 2
    result[:STRANDS] += offset[:, None] * fade[None, :, None]
    return fitted_positions(result, destination)


def guide_set(rng, fibers, candidates, anchors):
    def signature(curves):
        return curves[:, [0, 1, 5, 11, 17, 23]].reshape(len(curves), -1).astype(np.float64)

    # Pick actual styled guides, with one representative per group.
    features = signature(candidates)
    centers, labels = kmeans2(features, GUIDES, iter=6, minit="++", rng=rng)
    chosen = []
    for group, center in enumerate(centers):
        members = np.flatnonzero(labels == group)
        require(len(members))
        error = np.sum((features[members] - center) ** 2, axis=1)
        chosen.append(members[error.argmin()])
    guides = candidates[chosen]
    _, links = cKDTree(signature(guides)).query(signature(fibers))
    _, bound = cKDTree(fibers[:, 0]).query(guides[:, 0])
    guides[:, 0] = fibers[bound, 0]
    return guides, links.astype("<u2"), anchors[bound]


def convert(cut, decoded):
    counts, uv, points, widths, guide = attributes(decoded)
    rng = np.random.default_rng(417)
    short = cut == "Hair_S_Casual"
    starts = np.cumsum(counts) - counts
    render = np.flatnonzero(guide == 0)
    ids = render[subsample(rng, points[starts[render]], short)]
    all_ids = np.concatenate([ids, np.flatnonzero(guide)])
    offsets = starts[all_ids, None] + SAMPLES * (counts[all_ids, None] - 1)
    left = np.floor(offsets).astype(int)
    right = np.ceil(offsets).astype(int)
    frac = offsets - left
    curves = points[left] + (points[right] - points[left]) * frac[..., None]
    diameters = (widths[left] + (widths[right] - widths[left]) * frac)[:STRANDS]
    if short:
        diameters *= 1.42
    quantized = np.clip(np.rint(diameters * 255 / .010), 1, 255).astype("u1")
    destination, anchors = bindings(uv[ids])
    paths = conform(curves, destination)
    fibers = paths[:STRANDS]
    guides, links, roots = guide_set(rng, fibers, paths[STRANDS:], anchors)
    with open("result.bin", "xb") as out:
        for field in (fibers, guides, links, quantized, anchors, roots):
            out.write(field.tobytes())


if __name__ == "__main__":
    decompress = decoder()
    if sys.argv[1] != "check":
        convert(sys.argv[1], geometry(sys.argv[1], decompress))
