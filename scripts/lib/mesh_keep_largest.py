#!/usr/bin/env python3
"""Keep the largest connected component(s) of a binary PLY triangle mesh.

Removes "floating" fragments (background, noise) that inflate Measure Box dimensions.
Standard library only, so it runs inside the OpenMVS image (python3, no numpy).

Usage: mesh_keep_largest.py IN.ply OUT.ply [MIN_RATIO]
  MIN_RATIO (default 1.0): keep every component with at least MIN_RATIO * (faces of the
  largest component). 1.0 = largest only; e.g. 0.2 also keeps big detached parts.

Connectivity is by shared vertices. On an unsupported PLY layout the input is copied
unchanged with a warning, so the pipeline never breaks because of this step.
"""
import shutil
import struct
import sys

SCALARS = {
    'char': 'b', 'int8': 'b', 'uchar': 'B', 'uint8': 'B',
    'short': 'h', 'int16': 'h', 'ushort': 'H', 'uint16': 'H',
    'int': 'i', 'int32': 'i', 'uint': 'I', 'uint32': 'I',
    'float': 'f', 'float32': 'f', 'double': 'd', 'float64': 'd',
}


class Unsupported(Exception):
    pass


def read_header(f):
    lines = []
    while True:
        line = f.readline()
        if not line:
            raise Unsupported('no end_header')
        line = line.decode('ascii', 'replace').rstrip('\r\n')
        lines.append(line)
        if line == 'end_header':
            return lines


def parse_header(lines):
    if lines[0] != 'ply':
        raise Unsupported('not a PLY file')
    fmt, elements = None, []
    for line in lines[1:]:
        tok = line.split()
        if not tok or tok[0] in ('comment', 'obj_info', 'end_header'):
            continue
        if tok[0] == 'format':
            fmt = tok[1]
        elif tok[0] == 'element':
            elements.append({'name': tok[1], 'count': int(tok[2]), 'props': []})
        elif tok[0] == 'property':
            elements[-1]['props'].append(tok[1:])
    if fmt == 'binary_little_endian':
        endian = '<'
    elif fmt == 'binary_big_endian':
        endian = '>'
    else:
        raise Unsupported('format %s (only binary PLY is supported)' % fmt)
    names = [e['name'] for e in elements]
    if names != ['vertex', 'face']:
        raise Unsupported('elements %s (expected vertex, face)' % names)
    vtx, face = elements
    if any(p[0] == 'list' for p in vtx['props']):
        raise Unsupported('list property in vertex element')
    vfmt = endian + ''.join(SCALARS[p[0]] for p in vtx['props'])
    xyz = [i for i, p in enumerate(vtx['props']) if p[1] in ('x', 'y', 'z')]
    if len(face['props']) != 1 or face['props'][0][0] != 'list':
        raise Unsupported('face element must have exactly one list property')
    _, cnt_t, idx_t, _ = face['props'][0]
    return endian, vtx, face, vfmt, xyz, SCALARS[cnt_t], SCALARS[idx_t]


def read_faces(data, n, endian, cnt_c, idx_c):
    # Fast path: all triangles (OpenMVS output).
    tri = struct.Struct(endian + cnt_c + idx_c * 3)
    if len(data) == n * tri.size:
        rows = list(tri.iter_unpack(data))
        if all(r[0] == 3 for r in rows):
            return [r[1:] for r in rows]
    cnt_s, idx_s = struct.Struct(endian + cnt_c), struct.calcsize(idx_c)
    faces, off = [], 0
    for _ in range(n):
        k = cnt_s.unpack_from(data, off)[0]
        off += cnt_s.size
        faces.append(struct.unpack_from(endian + idx_c * k, data, off))
        off += k * idx_s
    return faces


def bbox(vertices, vfmt, xyz, keep=None):
    lo, hi = [float('inf')] * 3, [float('-inf')] * 3
    for i, v in enumerate(struct.iter_unpack(vfmt, vertices)):
        if keep is not None and not keep[i]:
            continue
        for k, j in enumerate(xyz):
            if v[j] < lo[k]: lo[k] = v[j]
            if v[j] > hi[k]: hi[k] = v[j]
    return [h - l for l, h in zip(lo, hi)]


def main():
    src, dst = sys.argv[1], sys.argv[2]
    min_ratio = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    try:
        with open(src, 'rb') as f:
            header = read_header(f)
            body = f.read()
        endian, vtx, face, vfmt, xyz, cnt_c, idx_c = parse_header(header)
    except (Unsupported, KeyError, ValueError, IndexError) as e:
        print('[!] mesh cleanup skipped (%s); copying mesh unchanged' % e)
        shutil.copyfile(src, dst)
        return

    nv, nf = vtx['count'], face['count']
    vsize = struct.calcsize(vfmt)
    vertices = body[:nv * vsize]
    faces = read_faces(body[nv * vsize:], nf, endian, cnt_c, idx_c)

    # Union-find over vertices.
    parent = list(range(nv))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for fc in faces:
        ra = find(fc[0])
        for b in fc[1:]:
            rb = find(b)
            if rb != ra:
                parent[rb] = ra
    roots = [find(fc[0]) for fc in faces]
    sizes = {}
    for r in roots:
        sizes[r] = sizes.get(r, 0) + 1
    ranked = sorted(sizes.values(), reverse=True)
    if not ranked:
        print('[!] empty mesh; copying unchanged')
        shutil.copyfile(src, dst)
        return
    threshold = ranked[0] * min_ratio
    keep_roots = {r for r, s in sizes.items() if s >= threshold}

    kept_faces = [fc for fc, r in zip(faces, roots) if r in keep_roots]
    used = bytearray(nv)
    for fc in kept_faces:
        for i in fc:
            used[i] = 1
    remap, new_vertices, n = [-1] * nv, bytearray(), 0
    for i in range(nv):
        if used[i]:
            remap[i] = n
            n += 1
            new_vertices += vertices[i * vsize:(i + 1) * vsize]

    out_header = []
    for line in header:
        tok = line.split()
        if tok[:2] == ['element', 'vertex']:
            line = 'element vertex %d' % n
        elif tok[:2] == ['element', 'face']:
            line = 'element face %d' % len(kept_faces)
        out_header.append(line)
    with open(dst, 'wb') as f:
        f.write(('\n'.join(out_header) + '\n').encode('ascii'))
        f.write(new_vertices)
        buf = bytearray()
        for fc in kept_faces:
            buf += struct.pack(endian + cnt_c + idx_c * len(fc), len(fc), *[remap[i] for i in fc])
        f.write(buf)

    before = bbox(vertices, vfmt, xyz)
    after = bbox(vertices, vfmt, xyz, used)
    fmt3 = lambda b: ' x '.join('%.3f' % v for v in b)
    print('[i] components: %d, largest (faces): %s' % (len(ranked), ', '.join(map(str, ranked[:5]))))
    print('[i] kept %d component(s): %d / %d faces (%.1f%%), %d / %d vertices'
          % (len(keep_roots), len(kept_faces), nf, 100.0 * len(kept_faces) / max(nf, 1), n, nv))
    print('[i] bbox (model units) before: %s' % fmt3(before))
    print('[i] bbox (model units) after:  %s' % fmt3(after))


if __name__ == '__main__':
    main()
