"""Read the editor properties needed by the material tables.

Inputs include text and uncooked packages. Parse them as data. Do not load
an Unreal module, follow references to arbitrary files, or execute a shader.
"""
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import struct
import sys


def require(ok):
    if not ok:
        raise ValueError('Unexpected property in the selected character release')


def asset_id(data):
    """Legacy identifier stored in the tables. Input verification uses SHA-256."""
    return hashlib.sha1(data, usedforsecurity=False).hexdigest()


@dataclass(frozen=True)
class Property:
    name: str
    types: list
    at: int
    limit: int
    flags: int


class Package:
    """Reader restricted to the two summary versions in this release."""
    def __init__(self, data):
        self.data = data
        require(self.unpack('I', 0)[0] == 0x9e2a83c1)
        version_at, padding = {-9: (48, 4), -8: (24, 8)}[self.int(4)]
        folder = version_at + padding + 20 * self.int(version_at)
        self.table = folder + 8 + self.int(folder)
        count, cursor = self.unpack('ii', self.table)
        require(0 < count <= 200000)
        self.names = []
        for _ in range(count):
            length = self.int(cursor)
            require(0 < length < 8192)
            self.names.append(data[cursor+4:cursor+3+length].decode('utf-8'))
            cursor += length + 8

    def unpack(self, fmt, at):
        require(at >= 0)
        return struct.unpack_from('<' + fmt, self.data, at)

    def int(self, at):
        return self.unpack('i', at)[0]

    def symbol(self, at):
        index, suffix = self.unpack('II', at)
        text = self.names[index]
        return text if not suffix else f'{text}_{suffix - 1}'

    def property(self, at, limit):
        name = self.symbol(at)
        pos = at + 8
        if name == 'None':
            return Property(name, [], pos, pos, 0)
        # Property types are stored in preorder, each node with its arity.
        types, needed = [], 1
        while needed:
            require(len(types) < 32)
            types.append(self.symbol(pos))
            needed += self.unpack('I', pos + 8)[0] - 1
            pos += 12
        length, flags = self.unpack('IB', pos)
        require(flags & ~25 == 0)
        pos += 9 if flags & 1 else 5
        require(pos + length <= limit)
        return Property(name, types, pos, pos + length, flags)

    def select(self, name, kind):
        if name in self.names and kind in self.names:
            pattern = struct.pack('<QQ', self.names.index(name), self.names.index(kind))
            for match in re.finditer(re.escape(pattern), self.data):
                yield self.property(match.start(), len(self.data))

    def integers(self, field):
        count = self.int(field.at)
        require(0 <= count <= 4096 and field.limit - field.at == 4 * (count + 1))
        return list(self.unpack(f'{count}i', field.at + 4))

    def record(self, at, end, depth=0):
        require(depth < 12)
        obj = {}
        while at < end:
            tag = self.property(at, end)
            at = tag.limit
            if not tag.types:
                break
            kind, pos = tag.types[0], tag.at
            if kind == 'StructProperty':
                if tag.types[1] == 'LinearColor':
                    value = self.unpack('4f', pos)
                else:
                    value, stop = self.record(pos, at, depth+1)
                    require(stop == at)
            elif kind == 'FloatProperty':
                value = self.unpack('f', pos)[0]
            elif kind == 'BoolProperty':
                value = bool(tag.flags & 16)
            elif kind in ('EnumProperty', 'NameProperty', 'ByteProperty'):
                value = self.symbol(pos).rsplit('::', 1)[-1]
            elif kind in ('SoftObjectProperty', 'IntProperty'):
                value = self.int(pos)
            else:
                raise ValueError('Unsupported preset property')
            require(tag.name not in obj)
            obj[tag.name] = value
        return obj, at

    def graph(self):
        # Keep graph edges as indices so callers can follow only the taps
        # consumed by the renderer. Never evaluate a graph.
        count, table = self.unpack('ii', self.table + 28 + self.int(self.table + 16))
        require(0 < count <= 4096)
        graph = {}
        for i in range(count):
            entry = table + i * 112
            name = self.symbol(entry + 16)
            if not name.startswith('MaterialExpression'):
                continue
            length, offset = self.unpack('QQ', entry + 28)
            end = offset + length
            require(end <= len(self.data))
            cursor = offset + 1
            node = {'op': name.removeprefix('MaterialExpression').partition('_')[0]}
            while cursor < end:
                tag = self.property(cursor, end)
                if not tag.types:
                    break
                cursor = tag.limit
                if tag.types[1:2] == ['ExpressionInput']:
                    node[tag.name] = self.int(tag.at)
                elif tag.types[0] == 'BoolProperty':
                    node[tag.name] = bool(tag.flags & 16)
                elif tag.name == 'ParameterName':
                    node[tag.name] = self.symbol(tag.at)
                elif tag.types[0] == 'FloatProperty':
                    node[tag.name] = round(self.unpack('f', tag.at)[0], 7)
                elif tag.name == 'DefaultValue' and tag.types[1:2] == ['LinearColor']:
                    node[tag.name] = [round(x, 6) for x in self.unpack('4f', tag.at)]
            graph[i+1] = node
        return graph


def properties(text, label):
    return text.split(label, 1)[1].split('{', 1)[1].split('}', 1)[0]


def defaults(header):
    values, ranges = {}, {}
    for group in ['Iris', 'Pupil', 'Cornea', 'Sclera']:
        section = properties(header, 'struct FMetaHumanCharacterEye'+group+'Properties')
        fields, bounds = {}, {}
        for annotation, name, value in re.findall(r'UPROPERTY\((.*)\)\s+float\s+(\w+)\s*=\s*([.\d-]+)f;', section):
            fields[name] = float(value)
            bounds[name] = [float(n) for n in re.findall(r'ClampM(?:in|ax)\s*=\s*"([^"]+)"', annotation)]
            require(len(bounds[name]) == 2)
        for name, color in re.findall(r'FLinearColor\s+(\w+)\s*=\s*FLinearColor::(\w+);', section):
            fields[name] = [int(color == 'White')] * 3 + [1]
        for name, option in re.findall(r'\bEMeta\w+\s+(\w+)\s*=\s*\w+::(\w+);', section):
            fields[name] = option
        for name, flag in re.findall(r'bool\s+(\w+)\s*=\s*(true|false);', section):
            fields[name] = flag == 'true'
        values[group], ranges[group] = fields, bounds
    return values, ranges


def eyes(data, cpp, materials):
    reset, ranges = defaults(data.text('Eyes.h'))
    presets = data.package('EyePresets')
    array, = presets.select('Presets', 'ArrayProperty')
    cursor, stock = array.at + 4, []
    require(presets.int(array.at) == 12)
    for _ in range(12):
        row, cursor = presets.record(cursor, array.limit)
        eyes = row['EyesSettings']
        stock.append(dict(label=row['PresetName'], EyeLeft=eyes['EyeLeft'], EyeRight=eyes['EyeRight']))
    require(cursor == array.limit)
    # Make integer-valued material floats explicit for byte-stable JSON
    # across the boundary from the JavaScript material instance reader.
    def floats(item):
        return list(map(float, item)) if isinstance(item, list) else float(item)
    initial = {}
    bindings = re.findall(r'ParameterValue\(TEXT\("([^"]+)"\),\s*OutEyeProperties\.(\w+)\.(\w+)', cpp)
    base = materials['base']
    for side in ('Left', 'Right'):
        inherited = base if side == 'Left' else base | materials['rightBase']
        params = inherited | materials[side]
        current = {key: obj.copy() for key, obj in reset.items()}
        for control, group, name in bindings:
            current[group][name] = floats(params[control])
        current['Iris']['BlendMethod'] = ('Radial' if params['Iris Color Blend Switch'] < .5 else 'Structural')
        initial['Eye' + side] = current
    names = ('Iris Shadow Details Color', 'Iris Color Hue Variation', 'Iris Color Value Variation',
             'Iris Saturation Variation', 'Pupil Feather Softness', 'IoR', 'Corneal Limbus Size',
             'Sclera Irritation Area Size')
    return dict(initial=initial, reset=reset, ranges=ranges, stock=stock,
                constants={k: floats(base[k]) for k in names})


def graphs(data):
    def read(name):
        package = data.package('M_eye_' + name + '_unified')
        nodes = package.graph()
        parameters = {n['ParameterName']: n.get('DefaultValue', 0) for n in nodes.values()
                      if n['op'] in ('ScalarParameter', 'VectorParameter')}
        return nodes, parameters, asset_id(package.data)

    graph, shell, shell_id = read('occlusion')
    mask_groups = {name: {} for name in ('Blur', 'BlurBorder', 'Shadow', 'ShadowBorder')}
    for node in graph.values():
        if node['op'] == 'SphereMask':
            name = graph[node['Radius']]['ParameterName'].removesuffix('_Radius')
            slot = int(bool(graph[node['A']].get('G'))) + 2 * int(graph[node['B']].get('R', 0))
            group, = [group for group in mask_groups if name.endswith(group)]
            mask_groups[group][slot] = name
    masks = [[slots[i] for i in range(4)] for slots in mask_groups.values()]
    # Walk the sum tree in sampling order.
    average, = [n for n in graph.values() if n['op'] == 'Divide' and n.get('ConstB') == 16]
    pending, offsets, seen = [average['A']], [], set()
    while pending:
        node_id = pending.pop()
        require(node_id not in seen and len(offsets) < 16)
        seen.add(node_id)
        item = graph[node_id]
        if item['op'] == 'Add':
            pending.extend([item['B'], item['A']])
        else:
            require(item['op'] == 'SceneColor')
            uv = graph[graph[item['Input']]['A']]
            offsets.append([uv['R'], uv['G']])
    require(len(offsets) == 16)
    liquid, tear, tear_id = read('lacrimal_fluid')
    # Node ids are part of this hash-pinned material graph revision.
    return dict(hashes=[shell_id, tear_id], shell=shell, masks=masks, offsets=offsets,
                blurScale=graph[41]['R'], tear=tear, shift=liquid[7]['R'],
                frequency=liquid[8]['R'], normalScale=liquid[9]['R'], normalStrength=liquid[10]['R'])


def quality(data):
    file = 'EditorRenderingQualitySettings'
    header, cpp = data.text(file + '.h'), data.text(file + '.cpp')
    meta = dict(revision=data.revision, source={
        'MetaHumanCharacter' + file + ext: hashlib.sha256(content.encode()).hexdigest()
        for ext, content in [('.cpp', cpp), ('.h', header)]})

    def value(v):
        if v == 'AEM_Manual':
            return 'Manual'
        return json.loads(v.removesuffix('f'))

    def flags(block):
        return {k: value(v) for k, v in re.findall(r'(\w+)\s*=\s*(true|false|\d+)[,;]', block)}

    defaults = flags(properties(header, 'struct FMetaHumanCharacterViewportRenderingFlags'))
    presets = {key: defaults | flags(code) for key, code in
               re.findall(r'ViewportRenderingFlags::(\w+)\s*=\s*\{([^}]*)}', cpp)}
    post = {k: value(v) for k, v in re.findall(r'Settings\.(\w+)\s*=\s*([\w.]+);', cpp)
            if not k.startswith('bOverride_')}
    require(len(defaults) == 11 and len(presets) == 3)
    return dict(meta=meta, presets=presets, post=post)


def overrides(package, inherited, fields):
    """Apply serialized map deletions and assignments on top of parent settings."""
    result = dict(inherited)
    for tag in fields:
        pos = tag.at
        remove = package.int(pos)
        pos += 4
        require(0 <= remove <= (tag.limit-pos) // 8)
        for _ in range(remove):
            del result[package.symbol(pos).rsplit('::', 1)[-1]]
            pos += 8
        count = package.int(pos)
        pos += 4
        require(pos + count * 16 == tag.limit)
        for offset in range(pos, tag.limit, 16):
            name = package.symbol(offset).rsplit('::', 1)[-1]
            res = package.symbol(offset + 8).rsplit('::Res', 1)[-1]
            result[name] = int(res)
    return result


def pipeline(data, url, quality, group, parents):
    name = Path(url).stem
    package = data.package(name)
    ancestor = [parents[Path(x).name] for x in package.names
                if x.startswith('/MetaHumanCharacter/BuildPipeline/') and Path(x).name in parents]
    require(len(ancestor) <= 1)
    base = ancestor[0] if ancestor else {}
    face_maps = []
    for struct_tag in package.select('MaxTextureResolutions', 'StructProperty'):
        cursor = struct_tag.at
        while cursor < struct_tag.limit:
            field = package.property(cursor, struct_tag.limit)
            if not field.types:
                break
            require(field.name == 'Face' and field.types[0] == 'MapProperty')
            face_maps.append(field)
            cursor = field.limit

    def levels(key, count):
        mapping = list(package.select(key.title() + 'LODs', 'ArrayProperty'))
        if not mapping:
            return base.get(key, list(range(count)))
        return package.integers(mapping[0])

    profiles = package.select('TextureResolutionsOverrides', 'MapProperty')
    parents[name] = dict(type=group, quality=quality, path=url,
                         sha1=asset_id(package.data),
                         face=levels('face', 8), body=levels('body', 4),
                         textureOverrides=overrides(package, base.get('textureOverrides', {}), profiles),
                         sourceLimits=overrides(package, base.get('sourceLimits', {}), face_maps))
    return parents[name]


def profiles(data):
    config = data.raw('DefaultMetaHumanCharacter.ini').decode()
    header = data.text('AssemblySettings.h')
    labels = dict(re.findall(r'(\w+)\s+UMETA\(DisplayName\s*=\s*"([^"]+)"', header))
    paths = dict(re.findall(r'FDirectoryPath\s+(\w+)\{\s*TEXT\("([^"]+)"', header))
    result, parents = {}, {}
    for kind, line in re.findall(r'^DefaultCharacter(Legacy|UEFN)Pipelines=(.*)$', config, re.M):
        for quality_name, url in re.findall(r'\((\w+),\s*"([^"]+)"\)', line):
            group = 'Cinematic' if quality_name == 'Cinematic' else ('Optimized' if kind == 'Legacy' else kind)
            key = group if group == quality_name else group + quality_name
            result[key] = pipeline(data, url, quality_name, group, parents)
    require(len(result) == 7)
    return dict(names=labels, profiles=result, root=paths['RootDirectory'], common=paths['CommonDirectory'],
                rev=data.revision)


def levels(mesh, head_names, teeth_name, lod_names):
    # Each uncooked skeletal material entry spans 52 bytes. Locate the
    # assignment array using two known slots and the serialized tally.
    marker = struct.pack('<Q', mesh.names.index(head_names[0]))
    positions = (m.start() for m in re.finditer(re.escape(marker), mesh.data))
    base, = [pos for pos in positions if pos >= 8 and mesh.int(pos-8) == 15
             and mesh.int(pos+52) == mesh.names.index(teeth_name)]
    table = [mesh.symbol(base + 52 * index) for index in range(15)]
    active = {}
    arrays = list(mesh.select('LODMaterialMap', 'ArrayProperty'))
    require(len(arrays) == 8)
    for level, field in enumerate(arrays):
        remap = mesh.integers(field) or range(9)
        current = [table[n if n >= 0 else i] for i, n in enumerate(remap)]
        lod = lod_names[min(level, len(lod_names)-1)]
        require(active.setdefault(lod, current) == current)
    return active


def slots(data, cpp):
    def slot_names(header, enum):
        text = properties(data.text(header), 'enum class EMetaHumanCharacter' + enum + 'Slot')
        return re.findall(r'^\s*(\w+)(?:\s*=\s*0)?,', text, re.M)

    head = slot_names('MaterialSet.h', 'SkinMaterial')
    features = slot_names('Skin.h', 'TeethAndEyes') + ['Body']
    names = dict(re.findall(r'::(\w+)SlotName\s*=\s*TEXT\("([^"]+)"\)', cpp))
    aliases = {'LacrimalFluid': 'EyeEdge', 'EyelashesHiLods': 'EyelashesHiLod'}
    head_slots = re.findall(r'TEXT\("(head[^"]*?_shader_shader)"\)', cpp)[:len(head)]
    ids = dict(zip(head, head_slots, strict=True))
    ids.update((k, names[aliases.get(k, k)]) for k in features)
    active = levels(data.package('SKM_Face'), head_slots, names['Teeth'], head)
    aliases = dict(EyeLeft='LeftEye', EyeRight='RightEye', EyeShell='EyeOcclusion',
                   Eyelashes='Eyelashes', EyelashesHiLods='Eyelashes')
    assignments = {}
    for key, path in re.findall(r'\bBase(\w+)\s*=\s*LoadObject.*?UE_PLUGIN_NAME "/([^".]+)\.', cpp):
        if Path(path).name.startswith('MI_') and not path.endswith('_VT') and 'M2M' not in path:
            assignments.setdefault(key, path)
    result = {}
    for key, symbol in ids.items():
        if key in head:
            field = 'HeadMaterial' + key.replace('to', '')
        else:
            field = aliases.get(key, key) + 'Material'
            field += {'Eyelashes': 'LOD0', 'EyelashesHiLods': 'HiLODs'}.get(key, '')
        path = assignments[field]
        digest = asset_id(data.raw(Path(path).name + '.uasset'))
        levels_used = [level for level, entries in active.items() if key == 'Body' or symbol in entries]
        require(bool(levels_used))
        result[key] = dict(slot=symbol, material=path, sha1=digest, levels=levels_used)
    return result


class Inputs:
    def __init__(self, job):
        self.revision = job['revision']
        self.files = job['files']

    def raw(self, name):
        path, length, sha = self.files[name]
        with open(path, 'rb') as stream:
            value = stream.read(length + 1)
        require(len(value) == length and hashlib.sha256(value).hexdigest() == sha)
        return value

    def text(self, suffix):
        return self.raw('MetaHumanCharacter' + suffix).decode('utf-8')

    def package(self, name):
        return Package(self.raw(name + '.uasset'))


def main():
    job = json.load(sys.stdin.buffer)
    data = Inputs(job)
    cpp = data.text('SkinMaterials.cpp')
    # Keep the layout stable across Python versions and Windows newlines.
    records = {
        'portrait/creator-eye-data': eyes(data, cpp, job['parameters']),
        'portrait/eye-graphs': graphs(data),
        'studio/quality-presets': quality(data),
        'studio/slot-index': slots(data, cpp),
        'assembly/profiles': profiles(data)
    }
    result = {}
    for name, record in records.items():
        options = dict(indent=2) if name != 'portrait/creator-eye-data' else dict(separators=(',', ':'), ensure_ascii=False)
        result['Tables/' + name + '.json'] = json.dumps(record, allow_nan=False, **options) + '\n'
    sys.stdout.buffer.write(json.dumps(result).encode('utf-8'))


if __name__ == '__main__':
    main()
