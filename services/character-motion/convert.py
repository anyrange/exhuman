"""Convert the pinned, uncooked 5.9 preview pair into Humanoit's Idle clip.

Only the fixed, digest-checked inputs in recipe.json are understood. This does
not run source code from a download or follow file references in a package.
"""
from collections import namedtuple
from pathlib import Path
import hashlib
import json
import re
import struct
import sys

import numpy as np


def require(ok):
    if not ok:
        raise ValueError('Unexpected preview package data')


def compact(data):
    return json.dumps(data, separators=(',', ':'), allow_nan=False)


def pretty(data):
    return (json.dumps(data, indent=2, allow_nan=False) + '\n').encode()


Field = namedtuple('Field', 'name start end index flags')


class Asset:
    """In-memory view of name tables and tagged fields in an editor asset."""

    def __init__(self, data):
        self.data = data
        self.sha1 = hashlib.sha1(data).hexdigest()
        require(struct.unpack_from('<Ii', data) == (0x9E2A83C1, -9))
        # The custom version array precedes the package and folder names.
        folder = 52 + 20 * self.uint(48)
        summary = folder + 8 + self.uint(folder)
        count, pos, _, self.references = struct.unpack_from('<4I', data, summary)
        self.names = []
        require(count < 5000)
        for _ in range(count):
            length = self.uint(pos)
            require(0 < length < 2048)
            self.names.append(data[pos+4:pos+3+length].decode())
            pos += length + 8  # length prefix, string and two 16-bit hashes
        self.payload = pos

    def uint(self, pos):
        return struct.unpack_from('<I', self.data, pos)[0]

    def symbol(self, pos):
        key, suffix = struct.unpack_from('<II', self.data, pos)
        name = self.names[key]
        return f'{name}_{suffix-1}' if suffix else name

    def field(self, pos):
        label = self.symbol(pos)
        pos += 8
        if label == 'None':
            return Field(label, pos, pos, 0, 0)
        # A preorder list of type references. Each node carries its child count.
        pending = 1
        for _ in range(16):
            pending += self.uint(pos+8) - 1
            pos += 12
            if not pending:
                break
        require(not pending)
        size, flags = struct.unpack_from('<IB', self.data, pos)
        pos += 5
        index = 0
        if flags & 1:
            index = self.uint(pos)
            pos += 4
        require(pos + size <= len(self.data) and flags & ~57 == 0)
        return Field(label, pos, pos+size, index, flags)

    def fields(self, name, kind):
        needle = struct.pack('<QQ', self.names.index(name), self.names.index(kind+'Property'))
        return [self.field(m.start()) for m in re.compile(re.escape(needle)).finditer(self.data, self.payload)]

    def rows(self, name):
        section, = self.fields(name, 'Array')
        pos = section.start + 4
        for _ in range(self.uint(section.start)):
            row = {}
            while pos < section.end:
                field = self.field(pos)
                pos = field.end
                if field.name == 'None':
                    break
                row[field.name, field.index] = field
            require(row)
            yield row
        require(pos == section.end)

    def sequence(self, asset):
        keys = re.search(rb'Number of Keys\x00.{4}(\d+)', self.data, re.S)
        timing = re.search(rb'PlatformTargetFrameRate\x00.{4}\(Default=\(Numerator=(\d+),Denominator=(\d+)', self.data, re.S)
        return dict(frames=int(keys[1]), fps=int(timing[1])/int(timing[2]), asset=asset, sha1=self.sha1)

    def samples(self, field, seq):
        # MovieSceneFloatChannel stores ticks separately from 28-byte keys.
        data, cursor = self.data, field.start
        _, _, width, count = struct.unpack_from('<BBII', data, cursor)
        times = cursor + 10
        stride, length = struct.unpack_from('<II', data, times + count*width)
        keys = times + count*width + 8
        footer = keys + stride*length
        require(width == 4 and stride == 28 and count == length and footer + 20 == field.end)
        default, available, num, den, _ = struct.unpack_from('<f4I', data, footer)
        if not count:
            require(available)
            return np.full(seq['frames'], default, dtype='<f4')
        ticks = np.frombuffer(data, '<i4', count, offset=times)
        frame = ticks * (seq['fps']*den/num)
        require(np.all(np.diff(frame) > 0))
        values = np.ndarray(count, '<f4', buffer=data, offset=keys, strides=(stride,))
        return np.interp(np.arange(seq['frames']), frame, values).astype('<f4')


def skeleton(asset):
    # Locate the reference hierarchy by the first bone name and record count.
    data = asset.data
    root = asset.names.index('root')
    pos = data.index(struct.pack('<IQi', 342, root, -1), asset.payload) + 4
    names, parents = [], []
    for i in range(342):
        name = asset.symbol(pos)
        parent, size = struct.unpack_from('<iI', data, pos+8)
        require(-1 <= parent < i and data[pos+16:pos+15+size].decode() == name)
        names.append(name)
        parents.append(parent)
        pos += 16 + size
    require(asset.uint(pos) == len(names))
    transforms = np.frombuffer(data, '<f8', len(names)*10, offset=pos+4).reshape(-1, 10)
    require(np.all(transforms[:, 7:] == 1))
    return names, parents, transforms


def control_names(dna):
    # Read only the expression names from the DNA definition layer.
    count, = struct.unpack_from('>I', dna, 7)
    directory = struct.iter_unpack('>4sIII', memoryview(dna)[11:11+16*count])
    pos = next(offset for tag, _, offset, _ in directory if tag == b'defn')

    def size():
        nonlocal pos
        value, = struct.unpack_from('>I', dna, pos)
        pos += 4
        return value

    def names():
        nonlocal pos
        for _ in range(size()):
            length = size()
            pos += length
            yield dna[pos-length:pos].decode()

    for _ in range(4):  # LOD indices and index rows
        length = size()
        pos += 2*length
        for _ in range(size()):
            length = size()
            pos += 2*length
    list(names())  # GUI names
    raw = list(names())
    return {label.split('.')[-1].lower(): i for i, label in enumerate(raw[:251])}


# Exact double-precision sin and cos of the half-angle used by the
# original -90 degree X rotation. Do not re-evaluate it in host libm.
Y_UP = (-0.7071067811865475, 0.0, 0.0, 0.7071067811865476)


def multiply(left, right):
    """Compose XYZW rotations in a fixed order, including signed zeros."""
    x, y, z, w = left
    i, j, k, r = right
    return (w*i + r*x + (y*k - z*j),
            w*j + r*y + (z*i - x*k),
            w*k + r*z + (x*j - y*i),
            w*r - (x*i + y*j + z*k))


def rotations(tracks):
    # Extrinsic XYZ. Keep the axis quaternions separate. Algebraically
    # equivalent fused products can change the sign bits of zero channels.
    angles = tracks * [1., -1., -1.] * (np.pi / 360.)
    sx, sy, sz = np.moveaxis(np.sin(angles), -1, 0)
    cx, cy, cz = np.moveaxis(np.cos(angles), -1, 0)
    xy = multiply((0., sy, 0., cy), (sx, 0., 0., cx))
    quat = np.stack(multiply((0., 0., sz, cz), xy), axis=-1)
    # The pinned Idle clip has an unanimated, identity root.
    require(np.all(angles[:, 0] == 0))
    quat[:, 0] = Y_UP
    reverse = (quat[1:] * quat[:-1]).sum(axis=2) < 0
    quat[1:] *= np.where(np.cumsum(reverse, axis=0) % 2, -1, 1)[:, :, None]
    return quat


def encode_idle(assets, controls, joints, clip):
    table = assets['DT_MH_TemplateAnimations']
    # Only the Idle row is in scope. Its soft references resolve to the two
    # verified sequence names already supplied by the installer.
    face_ref = table.fields('FaceAnimation', 'SoftObject')[0]
    body_ref = table.fields('BodyAnimation', 'SoftObject')[0]
    idle_row = struct.pack('<Q', table.names.index('Idle'))
    offset = table.data.rfind(idle_row, table.payload, face_ref.start)
    require(offset >= 0 and table.field(offset+8) == face_ref and table.field(face_ref.end) == body_ref)

    def select(ref):
        entry = table.references + 20 * table.uint(ref.start)
        name = table.symbol(entry+8)
        return assets[name], assets[name].sequence(name)

    body, motion = select(body_ref)
    face, expressions = select(face_ref)
    payload = bytearray()

    def encode(values):
        # One first-frame value per channel, then only nonconstant columns.
        data = np.asarray(values, dtype='<f4')
        require(np.isfinite(data).all())
        variable = np.any(data != data[0], axis=(0, 2))
        payload.extend(data[0].tobytes())
        payload.extend(data[:, variable, :].tobytes())
        return np.nonzero(variable)[0].tolist()

    frames = motion['frames']
    tracks = np.empty((frames, len(joints), 9), dtype=np.float32)
    unmatched = {name.lower(): i for i, name in enumerate(joints)}
    for row in body.rows('TransformParameterNamesAndCurves'):
        key = body.symbol(row['ParameterName', 0].start).removesuffix('_CONTROL').lower()
        joint = unmatched.pop(key)
        for k, kind in enumerate(('Translation', 'Rotation', 'Scale')):
            for axis in range(3):
                tracks[:, joint, k*3+axis] = body.samples(row[kind, axis], motion)
    require(not unmatched)
    # Convert to DNA coordinates, metres and continuous XYZW quaternions.
    quat = rotations(tracks[:, :, 3:6])
    motion.update(r=encode(quat), t=encode(tracks[:, :, :3]*[.01, -.01, .01]), s=encode(tracks[:, :, 6:]))

    columns = {}
    total = 0
    for row in face.rows('ScalarParameterNamesAndCurves'):
        name = face.symbol(row['ParameterName', 0].start).removesuffix('_CONTROL').removesuffix('_CURVE').lower()
        require(name.startswith('ctrl_expressions_'))
        index = controls[name.removeprefix('ctrl_expressions_')]
        total += 1
        values = face.samples(row['ParameterCurve', 0], expressions)
        if np.any(values > 0):
            columns[index] = values
    expressions.update(inputs=total, unmapped=[], other=0, ids=list(columns),
                       values=encode(np.column_stack(list(columns.values()))[:, :, None]))
    meta = compact(dict(id='Idle', row='Idle', body=motion, face=expressions)).encode()
    archive = struct.pack('<4sI', b'FMO1', len(meta)) + meta + bytes(-len(meta) % 4) + payload
    # Companion packs the raw clip and independently checks both the clip
    # and this catalog against the release before staging either one.
    summary = dict(frames=frames, fps=motion['fps'], length=(frames-1)/motion['fps'],
                   bytes=clip['bytes'], sha256=clip['sha256'])
    index = {key: dict(asset=s['asset'], frames=s['frames'], fps=int(s['fps']), sha1=s['sha1'])
             for key, s in [('body', motion), ('face', expressions)]}
    return archive, pretty(dict(table=table.sha1, clips=dict(Idle=summary))), pretty(dict(Idle=index))


def constraint_order(pins, parents, origin):
    """The sequential solve needs a reproducible far-to-near constraint order.

    Equal distances are significant. Partition about the middle depth and
    use first-maximum selection within small partitions to resolve ties.
    """
    distance = {}
    for group in pins:
        node = group[-1]
        ancestors = []
        while node != origin:
            node = parents[node]
            require(node >= 0)
            ancestors.append(node)
        for index, bone in enumerate(ancestors):
            distance[bone] = len(ancestors) - index - 1

    def order(nodes):
        if len(nodes) <= 8:
            while nodes:
                first = max(nodes, key=distance.get)
                nodes[nodes.index(first)] = nodes[-1]
                nodes.pop()
                yield first
            return
        midpoint = len(nodes) // 2
        pivot = nodes[midpoint]
        nodes[midpoint] = nodes[0]
        level = distance[pivot]
        first, last = 1, len(nodes)-1
        while True:
            while first < len(nodes) and distance[nodes[first]] <= level:
                first += 1
            while last > 0 and distance[nodes[last]] >= level:
                last -= 1
            if first >= last:
                break
            nodes[first], nodes[last] = nodes[last], nodes[first]
        if last:
            nodes[0] = nodes[last]
        yield from order(nodes[first:])
        yield pivot
        yield from order(nodes[:last])

    result = list(order(list(distance)))
    require(sorted(result) == sorted(distance))
    return result


def retarget(assets, hierarchy):
    names, parents, bind = hierarchy
    rig = assets['IK_MH_IKRig']
    target = assets['RTG_MH_IKRig']
    skeleton_asset = assets['SKM_Body']
    lookup = {name: i for i, name in enumerate(names)}
    root = lookup[rig.symbol(rig.fields('RootBone', 'Name')[0].start)]

    def bone(row, field):
        reference = rig.field(row[field, 0].start)
        require(reference.name == 'BoneName')
        return lookup[rig.symbol(reference.start)]

    def number(field, kind='Float'):
        prop, = rig.fields(field, kind)
        return struct.unpack_from('<I' if kind == 'Int' else '<f', rig.data, prop.start)[0]

    paths = {}
    goals = {}
    participating = {root}
    for row in rig.rows('BoneChains'):
        first, last = bone(row, 'StartBone'), bone(row, 'EndBone')
        path = [last]
        while path[-1] != first:
            parent = parents[path[-1]]
            require(parent >= 0)
            path.append(parent)
        path.reverse()
        paths[rig.symbol(row['ChainName', 0].start)] = path
        participating.update(path)
        goal = rig.symbol(row['IKGoalName', 0].start)
        if goal != 'None':
            goals[goal] = path
    targets = {target.symbol(f.start) for f in target.fields('TargetChainName', 'Name')}
    require(set(paths) <= targets)
    pins = [goals[rig.symbol(row['Goal', 0].start)] for row in rig.rows('AllGoalSettings')]
    require(len(pins) == 4 and len(participating) == 64)
    stiffness, hinges = {}, {}
    for entry in rig.rows('AllBoneSettings'):
        name = rig.symbol(entry['Bone', 0].start)
        value, = struct.unpack_from('<f', rig.data, entry['RotationStiffness', 0].start)
        if value:
            stiffness[name] = value
        if entry['bUsePreferredAngles', 0].flags & 16:
            angles = struct.unpack_from('<ddd', rig.data, entry['PreferredAngles', 0].start)
            hinges[name] = -angles[2]

    references = []
    for index in sorted(participating):
        x, y, z, w, px, py, pz = bind[index, :7].tolist()
        quaternion = [-x, y, -z, w]
        offset = [px, -py, pz]
        parent = parents[index]
        if parent < 0:
            require(quaternion == [0, 0, 0, 1] and offset == [0, 0, 0])
            quaternion = Y_UP
            offset = [0., 0., 0.]
        references.append([names[index], names[parent] if parent >= 0 else '', *offset, *quaternion])

    def named(indices):
        return [names[i] for i in indices]

    chains = sorted(paths.items(), key=lambda row: row[1][0])
    hashes = [asset.sha1 for asset in (target, rig, skeleton_asset)]
    # The installed data format is a literal table. Preserve the legacy
    # header and whitespace, which are included in the package checksum.
    lines = [
        '// Generated by scripts/motion/retarget.py from the three licensed 5.9 preview packages.',
        '// SKM_Body local transforms in DNA basis, centimetres, XYZW.',
        'export const packageHashes=' + compact(hashes),
        'export const profile={',
        '  source:[',
        ',\n'.join('    ' + compact(row) for row in references),
        '  ],',
        '  chains:{',
        ',\n'.join('    ' + key + ':' + compact(named(path)) for key, path in chains),
        '  },',
    ]
    profile = dict(pins=list(map(named, pins)), order=named(constraint_order(pins, parents, root)),
                   stiffness=stiffness, hinges=hinges, mass=number('MassMultiplier'),
                   relaxation=number('OverRelaxation'), maxAngle=number('MaxAngle'),
                   subIterations=number('SubIterations', 'Int'), iterations=number('Iterations', 'Int'))
    lines.extend(f'  {key}:{compact(value)},' for key, value in profile.items())
    return ('\n'.join(lines) + '\n}\n').encode()


def convert(job):
    assets = {}
    for name, (path, size, digest) in job['sources'].items():
        content = Path(path).read_bytes()
        require(len(content) == size and hashlib.sha256(content).hexdigest() == digest)
        if name == 'SKM_Face.dna':
            controls = control_names(content)
        else:
            assets[Path(name).stem] = Asset(content)
    hierarchy = skeleton(assets['SKM_Body'])
    idle, catalog, index = encode_idle(assets, controls, hierarchy[0], job['clip'])
    generated = {
        'Runtime/motion/Idle.fmo': idle,
        'Tables/motion/catalog.json': catalog,
        'Tables/motion/retarget-data.js': retarget(assets, hierarchy),
        'Tables/motion/sequence-index.json': index
    }
    require(generated.keys() == set(job['outputs']))
    for key in job['outputs']:
        sys.stdout.buffer.write(generated[key])


if __name__ == '__main__':
    convert(json.load(sys.stdin.buffer))
