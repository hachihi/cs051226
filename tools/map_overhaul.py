#!/usr/bin/env python3
"""
Map Diversity Overhaul Generator (AHIHI CS 0.12)
Thiết kế chiến thuật trước -> sinh bản đồ 3D + Map Pack SDK (.glb, blueprint.json, spawns.json, lighting.json).
4 bản đồ tiêu biểu đạt chuẩn >= 85/100:
  1. factory  - Nhà máy công nghiệp (mới, nhiều tầng, cầu thang & sàn cầu thép)
  2. nhatrang - Cảng biển Nha Trang (làm lại toàn diện: bến chữ L, boong tàu lên được, cần cẩu cổng)
  3. hoian    - Phố cổ Hội An (làm lại toàn diện: kênh nước, Chùa Cầu, nhà ống 2 tầng + cầu ban công)
  4. iceland  - Căn cứ tuyết Iceland (làm lại toàn diện: hầm ngầm, hào tuyết, sân bay trực thăng, đài radar)
"""
import collections
import json
import math
import os
import struct
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SERVER_MAPS = os.path.join(ROOT, 'server', 'src', 'maps')
CLIENT_MAPS = os.path.join(ROOT, 'client', 'assets', 'maps')
PACKS_DIR = os.path.join(CLIENT_MAPS, 'packs')

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from map_overhaul_extra import (
    build_subway,
    build_cargoship,
    build_saigon,
    build_sapa,
    build_angkor,
    exposed_spawn_los_pairs,
    upgrade_special_test_maps,
    upgrade_remaining_standard_maps,
)


def r3(v):
    return round(float(v), 3)


def hex_to_rgba(hx):
    s = (hx or '#808080').lstrip('#')
    if len(s) == 3:
        s = ''.join(ch * 2 for ch in s)
    try:
        r = int(s[0:2], 16) / 255.0
        g = int(s[2:4], 16) / 255.0
        b = int(s[4:6], 16) / 255.0
    except Exception:
        r, g, b = 0.5, 0.5, 0.5
    return [round(r, 4), round(g, 4), round(b, 4), 1.0]


def mat_pbr(mat_name):
    if mat_name in ('metal', 'container', 'barrel'):
        return 0.45, 0.72
    if mat_name == 'water':
        return 0.12, 0.08
    if mat_name in ('wood', 'crate'):
        return 0.82, 0.04
    if mat_name in ('grass', 'sand', 'snow'):
        return 0.94, 0.0
    return 0.85, 0.05


def box_mesh_data(cx, cy, cz, sx, sy, sz):
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    faces = [
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
        ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)]),
        ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)]),
        ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)]),
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)]),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)]),
    ]
    pos, norm, idx = [], [], []
    base = 0
    for n, quad in faces:
        for vx, vy, vz in quad:
            pos.extend([cx + vx, cy + vy, cz + vz])
            norm.extend(n)
        idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])
        base += 4
    return pos, norm, idx


def prism_mesh_data(cx, cy, cz, w, h, d, ry=0.0):
    x0, x1 = -w * 0.5, w * 0.5
    z0, z1 = -d * 0.5, d * 0.5
    yb, yt = -h * 0.5, h * 0.5
    pts = [
        (x0, yb, z1), (x1, yb, z1), (x1, yt, 0.0), (x0, yt, 0.0),
        (x1, yb, z0), (x0, yb, z0), (x0, yt, 0.0), (x1, yt, 0.0),
        (x0, yb, z0), (x0, yb, z1), (x0, yt, 0.0),
        (x1, yb, z1), (x1, yb, z0), (x1, yt, 0.0),
        (x0, yb, z0), (x1, yb, z0), (x1, yb, z1), (x0, yb, z1),
    ]
    c_ry, s_ry = math.cos(ry), math.sin(ry)

    def xform(v):
        vx, vy, vz = v
        rx = vx * c_ry + vz * s_ry
        rz = -vx * s_ry + vz * c_ry
        return (cx + rx, cy + vy, cz + rz)

    tris_pts = [
        (pts[0], pts[1], pts[2]), (pts[0], pts[2], pts[3]),
        (pts[4], pts[5], pts[6]), (pts[4], pts[6], pts[7]),
        (pts[8], pts[9], pts[10]),
        (pts[11], pts[12], pts[13]),
        (pts[14], pts[15], pts[16]), (pts[14], pts[16], pts[17]),
    ]
    pos, norm, idx = [], [], []
    base = 0
    for a, b, c in tris_pts:
        pa, pb, pc = xform(a), xform(b), xform(c)
        ux, uy, uz = pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]
        vx, vy, vz = pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        n = (nx / ln, ny / ln, nz / ln)
        for p in (pa, pb, pc):
            pos.extend(p)
            norm.extend(n)
        idx.extend([base, base + 1, base + 2])
        base += 3
    return pos, norm, idx


def write_glb(filepath, meshes):
    """Ghi file nhị phân glTF 2.0 (.glb) hợp lệ, đọc được trực tiếp bởi Three.js GLTFLoader."""
    bin_buf = bytearray()
    buffer_views = []
    accessors = []
    materials = []
    mat_cache = {}
    gltf_meshes = []
    nodes = []

    def pad4(buf):
        rem = len(buf) % 4
        if rem:
            buf.extend(b'\x00' * (4 - rem))

    def get_mat(color_hex, mat_kind):
        key = (color_hex, mat_kind)
        if key in mat_cache:
            return mat_cache[key]
        rough, metal = mat_pbr(mat_kind)
        idx = len(materials)
        materials.append({
            "name": f"{mat_kind}_{idx}",
            "pbrMetallicRoughness": {
                "baseColorFactor": hex_to_rgba(color_hex),
                "roughnessFactor": rough,
                "metallicFactor": metal,
            },
        })
        mat_cache[key] = idx
        return idx

    # Gộp theo vật liệu để số primitive trong GLB gọn nhẹ
    grouped = collections.defaultdict(lambda: [[], [], []])  # mat_idx -> [pos, norm, idx]
    for item in meshes:
        kind = item['kind']
        p = item['p']
        s = item['s']
        c = item.get('c', '#888888')
        mk = item.get('m', 'stone')
        ry = item.get('ry', 0.0)
        if kind == 'prism':
            pos, norm, idx = prism_mesh_data(p[0], p[1], p[2], s[0], s[1], s[2], ry)
        else:
            pos, norm, idx = box_mesh_data(p[0], p[1], p[2], s[0], s[1], s[2])
        midx = get_mat(c, mk)
        g_pos, g_norm, g_idx = grouped[midx]
        v_offset = len(g_pos) // 3
        g_pos.extend(pos)
        g_norm.extend(norm)
        g_idx.extend([i + v_offset for i in idx])

    primitives = []
    for midx, (pos, norm, idx) in grouped.items():
        if not idx:
            continue
        pad4(bin_buf)
        pos_off = len(bin_buf)
        bin_buf.extend(struct.pack(f'<{len(pos)}f', *pos))
        pos_len = len(bin_buf) - pos_off

        pad4(bin_buf)
        norm_off = len(bin_buf)
        bin_buf.extend(struct.pack(f'<{len(norm)}f', *norm))
        norm_len = len(bin_buf) - norm_off

        pad4(bin_buf)
        idx_off = len(bin_buf)
        bin_buf.extend(struct.pack(f'<{len(idx)}I', *idx))
        idx_len = len(bin_buf) - idx_off

        xs = pos[0::3]
        ys = pos[1::3]
        zs = pos[2::3]

        bv_pos = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": pos_off, "byteLength": pos_len, "target": 34962})
        bv_norm = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": norm_off, "byteLength": norm_len, "target": 34962})
        bv_idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": idx_off, "byteLength": idx_len, "target": 34963})

        acc_pos = len(accessors)
        accessors.append({
            "bufferView": bv_pos, "componentType": 5126, "count": len(pos) // 3, "type": "VEC3",
            "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)],
        })
        acc_norm = len(accessors)
        accessors.append({
            "bufferView": bv_norm, "componentType": 5126, "count": len(norm) // 3, "type": "VEC3",
        })
        acc_idx = len(accessors)
        accessors.append({
            "bufferView": bv_idx, "componentType": 5125, "count": len(idx), "type": "SCALAR",
        })

        primitives.append({
            "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm},
            "indices": acc_idx,
            "material": midx,
        })

    if not primitives:
        pos, norm, idx = box_mesh_data(0, -0.05, 0, 10, 0.1, 10)
        midx = get_mat('#555555', 'stone')
        pad4(bin_buf)
        pos_off = len(bin_buf); bin_buf.extend(struct.pack(f'<{len(pos)}f', *pos)); pos_len = len(bin_buf) - pos_off
        norm_off = len(bin_buf); bin_buf.extend(struct.pack(f'<{len(norm)}f', *norm)); norm_len = len(bin_buf) - norm_off
        idx_off = len(bin_buf); bin_buf.extend(struct.pack(f'<{len(idx)}I', *idx)); idx_len = len(bin_buf) - idx_off
        buffer_views.extend([
            {"buffer": 0, "byteOffset": pos_off, "byteLength": pos_len, "target": 34962},
            {"buffer": 0, "byteOffset": norm_off, "byteLength": norm_len, "target": 34962},
            {"buffer": 0, "byteOffset": idx_off, "byteLength": idx_len, "target": 34963},
        ])
        accessors.extend([
            {"bufferView": 0, "componentType": 5126, "count": len(pos) // 3, "type": "VEC3", "min": [-5, -0.1, -5], "max": [5, 0, 5]},
            {"bufferView": 1, "componentType": 5126, "count": len(norm) // 3, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5125, "count": len(idx), "type": "SCALAR"},
        ])
        primitives.append({"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": midx})

    pad4(bin_buf)
    gltf_meshes.append({"name": "MapGeometry", "primitives": primitives})
    nodes.append({"name": "MapRoot", "mesh": 0})
    gltf = {
        "asset": {"version": "2.0", "generator": "AHIHI MapOverhaul SDK 2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "meshes": gltf_meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4:
        json_bytes += b' '
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    with open(filepath, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total_len))
        f.write(struct.pack('<II', len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack('<II', len(bin_buf), 0x004E4942))
        f.write(bin_buf)


class MapBuilder:
    def __init__(self, map_id, name, size, tag, desc, theme, wall_m='wall', wall_c='#6b7076', wall_h=6.0, indoor=False):
        self.id = map_id
        self.name = name
        self.size = size
        self.tag = tag
        self.desc = desc
        self.theme = theme
        self.indoor = indoor
        self.boxes = []
        self.decor = []
        self.blueprint = {}
        self.bomb_sites = []
        self.footprint = {}
        self.sp = {}
        self.half = size / 2.0
        t = 1.0
        for p, s in (
            ([0, wall_h / 2, -self.half - t / 2], [size + 2, wall_h, t]),
            ([0, wall_h / 2, self.half + t / 2], [size + 2, wall_h, t]),
            ([self.half + t / 2, wall_h / 2, 0], [t, wall_h, size + 2]),
            ([-self.half - t / 2, wall_h / 2, 0], [t, wall_h, size + 2]),
        ):
            self.box(p, s, wall_m, wall_c)

    def box(self, p, s, m, c):
        self.boxes.append({"p": [r3(v) for v in p], "s": [r3(v) for v in s], "c": c, "m": m})

    def dec(self, k, p, s, c, m='plaster', r=None, **kw):
        d = {"k": k, "p": [r3(v) for v in p], "s": [r3(v) for v in s], "c": c, "m": m}
        if r:
            d["r"] = [r3(v) for v in r]
        d.update(kw)
        self.decor.append(d)

    def stairs(self, fixed_coord, start_coord, direction, n, width, h_step, depth, mat, col, axis='z', base_y=0.0):
        """Sinh cầu thang đạt chuẩn 2.5D NavGrid (h_step <= 0.42)."""
        for i in range(n):
            h = h_step * (i + 1)
            pos = start_coord + direction * (depth * i + depth * 0.5)
            cy = base_y + h * 0.5
            if axis == 'z':
                self.box([fixed_coord, cy, pos], [width, h, depth], mat, col)
            else:
                self.box([pos, cy, fixed_coord], [depth, h, width], mat, col)

    def tree(self, x, z, h=3.4, foliage='#4b7a38', radius=1.6, trunk_c='#6b4a2e'):
        self.box([x, h / 2, z], [0.55, h, 0.55], 'wood', trunk_c)
        self.dec('sphere', [x, h + radius * 0.55, z], [radius], foliage, 'grass')
        self.dec('sphere', [x + 0.55, h + radius * 0.15, z + 0.45], [radius * 0.72], foliage, 'grass')

    def palm(self, x, z, h=4.8):
        self.box([x, h / 2, z], [0.5, h, 0.5], 'wood', '#7a5a38')
        for a in range(6):
            ang = a * math.pi / 3
            self.dec('box', [x + math.cos(ang) * 1.45, h + 0.2, z + math.sin(ang) * 1.45],
                     [2.7, 0.1, 0.65], '#4b8236', 'grass', r=[0, -ang, 0.32])

    def set_spawns(self, pts_a, pts_b, yaw_a=0.0, yaw_b=3.14159265):
        self.sp = {
            "A": {"yaw": round(yaw_a, 6), "points": [[r3(x), r3(z)] for x, z in pts_a]},
            "B": {"yaw": round(yaw_b, 6), "points": [[r3(x), r3(z)] for x, z in pts_b]},
        }

    def set_blueprint(self, bp):
        self.blueprint = bp
        self.bomb_sites = bp.get('bombSites', [])
        self.footprint = bp.get('footprint', {})

    def data(self):
        return {
            "id": self.id,
            "name": self.name,
            "tag": self.tag,
            "desc": self.desc,
            "size": self.size,
            "theme": self.theme,
            "spawns": self.sp,
            "bombSites": self.bomb_sites,
            "footprint": self.footprint,
            "blueprint": self.blueprint,
            "boxes": self.boxes,
            "decor": self.decor,
            "sky": self.theme.get('fog', '#9db4c8'),
            "floorColor": self.theme.get('ground', {}).get('c', '#3b4148'),
        }


# ==============================================================================
# 1. FACTORY - NHÀ MÁY CÔNG NGHIỆP (Bản đồ mới)
# ==============================================================================
def build_factory():
    theme = {
        "kind": "factory",
        "ambient": ["sparks"],
        "ground": {"kind": "concrete", "c": "#3a3f46"},
        "fog": "#7e8a96",
        "fogNear": 55,
        "fogFar": 210,
        "sky": {"top": "#354659", "mid": "#6d7d8c", "horizon": "#a7b1ba"},
        "wet": 0.45,
        "sunDir": [-0.35, 0.85, -0.3],
        "sunColor": "#ffe4c0",
        "sunI": 2.9,
        "hemi": ["#aab8c6", "#4b4a46"],
    }
    m = MapBuilder(
        'factory',
        'Nhà máy công nghiệp',
        76,
        'Chiến thuật · Nhiều tầng',
        'Nhà máy lắp ráp công nghiệp 2 tầng: sàn cầu thép trên cao nối hai cánh, băng chuyền dây chuyền A, kho bồn hóa chất B và phòng tuabin trung tâm.',
        theme,
        wall_m='brick',
        wall_c='#494f56',
        wall_h=7.0,
        indoor=True,
    )

    # Khối kiến trúc bo góc tạo mặt bằng giật cấp bất đối xứng (stepped Z-shape)
    m.box([-33.0, 3.5, -31.0], [10.0, 7.0, 14.0], 'wall', '#3e434a')  # Khối góc Tây Bắc
    m.box([33.0, 3.5, 31.0], [10.0, 7.0, 14.0], 'wall', '#3e434a')    # Khối góc Đông Nam

    # Tường phân khu Tây (A Main vs Mid) - chừa 2 cửa thông 4m
    m.box([-13.0, 2.5, -28.0], [1.4, 5.0, 14.0], 'wall', '#555c64')
    m.box([-13.0, 2.5, -6.0], [1.4, 5.0, 14.0], 'wall', '#555c64')
    m.box([-13.0, 2.5, 16.0], [1.4, 5.0, 14.0], 'wall', '#555c64')

    # Tường phân khu Đông (Mid vs B Silo) - lệch pha bất đối xứng
    m.box([13.0, 2.5, -16.0], [1.4, 5.0, 14.0], 'wall', '#555c64')
    m.box([13.0, 2.5, 6.0], [1.4, 5.0, 14.0], 'wall', '#555c64')
    m.box([13.0, 2.5, 28.0], [1.4, 5.0, 14.0], 'wall', '#555c64')

    # Khối Tuabin Trung Tâm (chặn bắn tỉa spawn-to-spawn)
    m.box([0.0, 2.4, 0.0], [9.5, 4.8, 7.2], 'metal', '#485460')
    m.box([-5.8, 0.75, 4.8], [2.4, 1.5, 2.4], 'crate', '#8c6e42')
    m.box([5.8, 0.75, -4.8], [2.4, 1.5, 2.4], 'crate', '#8c6e42')
    m.dec('cyl', [0.0, 5.6, 0.0], [2.6, 2.6, 1.6, 16], '#697480', 'metal')
    m.dec('cyl', [0.0, 6.5, 0.0], [0.9, 0.9, 2.2, 12], '#b56e2c', 'metal')

    # Sàn cầu thép tầng 2 Tây (y = 3.2m) + 2 cầu thang lên từ Nam & Bắc
    m.box([-30.5, 3.05, -2.0], [5.0, 0.3, 30.0], 'metal', '#5d6670')
    # Lan can thấp chắn rơi một phần (vẫn bắn qua được)
    m.box([-28.2, 3.65, -2.0], [0.35, 0.9, 10.0], 'metal', '#c79b26')
    m.stairs(-30.5, 21.0, -1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')
    m.stairs(-30.5, -25.0, 1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')

    # Sàn cầu thép tầng 2 Đông (y = 3.2m) + 2 cầu thang
    m.box([30.5, 3.05, 2.0], [5.0, 0.3, 30.0], 'metal', '#5d6670')
    m.box([28.2, 3.65, 2.0], [0.35, 0.9, 10.0], 'metal', '#c79b26')
    m.stairs(30.5, 25.0, -1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')
    m.stairs(30.5, -21.0, 1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')

    # Cầu thép trên cao bắc ngang Mid ở z = -8.5 (y = 3.2m, dưới gầm thoáng 2.9m)
    m.box([0.0, 3.05, -8.5], [56.0, 0.3, 3.2], 'metal', '#59636e')
    m.box([-6.0, 3.6, -7.0], [6.0, 0.8, 0.25], 'metal', '#c79b26')
    m.box([6.0, 3.6, -10.0], [6.0, 0.8, 0.25], 'metal', '#c79b26')

    # Khu A (Dây chuyền lắp ráp phía Tây Bắc)
    m.box([-21.0, 0.7, -14.0], [2.6, 1.4, 8.0], 'metal', '#4e5862')
    m.box([-21.0, 0.7, -3.5], [2.4, 1.4, 2.4], 'crate', '#9b7b4c')
    m.box([-16.5, 1.1, -21.0], [2.2, 2.2, 2.2], 'crate', '#8a6b3e')
    m.box([-25.0, 0.6, -21.0], [1.4, 1.2, 1.4], 'barrel', '#2f6a4f')

    # Khu B (Bãi bồn hóa chất phía Đông Nam)
    for bx, bz, col in [(20.5, 8.0, '#3e5e7a'), (24.5, 17.5, '#7a4538'), (17.5, 19.5, '#8a6b3e')]:
        m.box([bx, 1.3, bz], [2.8, 2.6, 2.8], 'metal', col)
        m.dec('cyl', [bx, 3.4, bz], [1.3, 1.3, 1.8, 16], col, 'metal')
    m.box([23.0, 0.65, 2.5], [3.6, 1.3, 1.8], 'crate', '#8f7248')

    # Vật cản sân Spawn & sân giữa
    m.box([-20.0, 1.25, 19.0], [4.5, 2.5, 2.0], 'container', '#2d5a6b')
    m.box([20.0, 1.25, -19.0], [4.5, 2.5, 2.0], 'container', '#8a4a2e')
    m.box([-6.0, 0.65, 20.0], [3.2, 1.3, 1.4], 'barrier', '#7a7e84')
    m.box([6.0, 0.65, -20.0], [3.2, 1.3, 1.4], 'barrier', '#7a7e84')
    m.box([-21.0, 0.6, 8.5], [1.4, 1.2, 1.4], 'barrel', '#a83c2b')
    m.box([21.0, 0.6, -8.5], [1.4, 1.2, 1.4], 'barrel', '#2f6a4f')

    # Trang trí công nghiệp: dầm cầu trục vàng, ống dẫn khí, đèn trần, vạch kẻ sàn
    for zz in (-22, -6, 10, 24):
        m.dec('box', [0, 7.2, zz], [74, 0.5, 0.6], '#b58e22', 'metal')
    for xx in (-22, 0, 22):
        m.dec('cyl', [xx, 6.2, 0], [0.22, 0.22, 74, 10], '#5a6068', 'metal', r=[1.5708, 0, 0])
    for lx, lz in [(-20, -14), (20, 14), (0, 0), (-20, 24), (20, -24), (0, -22), (0, 22)]:
        m.dec('box', [lx, 6.85, lz], [2.4, 0.16, 0.8], '#ffe3a8', 'plaster')
    for i in range(10):
        m.dec('plane', [-21.0, 0.02, -17.5 + i * 0.8], [2.4, 0.35], '#c9a227' if i % 2 == 0 else '#1e2024')

    # Spawn bất đối xứng: A ở Tây Nam, B ở Đông Bắc
    m.set_spawns(
        [[-26, 30], [-23, 30], [-20, 30], [-17, 30], [-14, 30]],
        [[14, -30], [17, -30], [20, -30], [23, -30], [26, -30]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "industrial-multi-level-factory",
        "tacticalProfile": "vertical-flank-and-close-mid",
        "footprint": {
            "shape": "stepped-z-industrial",
            "width": 76,
            "depth": 76,
            "areaRatio": 0.78,
            "polygon": [[-28, -38], [38, -38], [38, 24], [28, 24], [28, 38], [-38, 38], [-38, -24], [-28, -24]],
            "carvedZones": ["NW Mechanical Cutout", "SE Courtyard Cutout"],
        },
        "bombSites": [
            {"id": "A", "name": "Dây chuyền lắp ráp Tây", "x": -17.5, "y": 0.0, "z": -14.0, "radius": 4.6},
            {"id": "B", "name": "Bồn chứa hóa chất Đông", "x": 16.5, "y": 0.0, "z": 13.0, "radius": 4.6},
        ],
        "routes": [
            {"id": "west_assembly", "name": "Cánh Tây – Dây chuyền A", "laneType": "main", "lengthM": 46, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-20, 0, 30], [-21, 0, 12], [-21, 0, -4], [-20, 0, -14]]},
            {"id": "mid_turbine", "name": "Trung tâm – Phòng Tuabin", "laneType": "mid", "lengthM": 58, "minWidthM": 3.8, "maxElevationM": 0.0,
             "waypoints": [[-16, 0, 26], [-8, 0, 10], [0, 0, -6], [8, 0, -14], [18, 0, -26]]},
            {"id": "east_silos", "name": "Cánh Đông – Kho Bồn B", "laneType": "main", "lengthM": 48, "minWidthM": 3.8, "maxElevationM": 0.0,
             "waypoints": [[20, 0, -30], [21, 0, -10], [20, 0, 4], [20, 0, 14]]},
            {"id": "overhead_catwalk", "name": "Sàn cầu thép tầng 2", "laneType": "vertical", "lengthM": 76, "minWidthM": 3.2, "maxElevationM": 3.2,
             "waypoints": [[-30.5, 0, 22], [-30.5, 3.2, -8.5], [0, 3.2, -8.5], [30.5, 3.2, -8.5], [30.5, 0, -22]]},
        ],
        "elevationZones": [
            {"id": "west_catwalk", "elevationM": 3.2, "desc": "Hành lang thép trên cao cánh Tây"},
            {"id": "mid_skybridge", "elevationM": 3.2, "desc": "Cầu thép bắc ngang phòng Tuabin"},
            {"id": "east_catwalk", "elevationM": 3.2, "desc": "Hành lang thép trên cao cánh Đông"},
        ],
        "ambushSpots": [[-11, 4], [11, -4], [-25, -20], [24, 18], [0, 3.2, -8.5]],
        "chokePoints": [[-13, -17], [-13, 5], [13, -5], [13, 17], [0, -8.5]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Central Turbine Block + Offset Partition Walls"},
            {"from": "mid_skybridge", "to": "siteA_approach", "maxRangeM": 34},
        ],
        "landmarks": ["Overhead Yellow Crane", "Central Turbine Core", "Chemical Silos", "Steel Skybridge"],
    })
    return m


# ==============================================================================
# 2. NHATRANG - CẢNG BIỂN NHA TRANG (Làm lại toàn diện)
# ==============================================================================
def build_nhatrang():
    theme = {
        "kind": "coastal",
        "ambient": ["mist"],
        "ground": {"kind": "tile", "c": "#8e9498"},
        "fog": "#bed5e4",
        "fogNear": 75,
        "fogFar": 270,
        "sky": {"top": "#2b73b8", "mid": "#75b3dc", "horizon": "#d6e9f2"},
        "wet": 0.45,
        "sunDir": [-0.38, 0.8, -0.35],
        "sunColor": "#fff2d6",
        "sunI": 3.4,
        "hemi": ["#cbe0f0", "#6a6e66"],
    }
    m = MapBuilder(
        'nhatrang',
        'Cảng biển Nha Trang',
        80,
        'Cảng biển · Boong tàu',
        'Cảng container chữ L sát biển: tàu hàng neo đậu lên boong qua cầu thang, nhà kho hải quan đi xuyên vào trong, cần cẩu giàn và mê cung container.',
        theme,
        wall_m='concrete',
        wall_c='#7c838a',
        wall_h=5.5,
        indoor=False,
    )

    # Vịnh biển hình chữ L + kênh nước phía Tây ngoài thân tàu (hình thái bến cảng không vuông)
    m.box([32.0, 0.9, 14.0], [16.0, 1.8, 52.0], 'water', '#256c8f')     # Vịnh Đông-Nam
    m.box([33.0, 0.9, -31.0], [14.0, 1.8, 18.0], 'water', '#256c8f')    # Vịnh Đông-Bắc
    m.box([-37.0, 0.9, 0.0], [6.0, 1.8, 80.0], 'water', '#226385')      # Kênh nước ngoài mạn tàu
    m.dec('plane', [32.0, 1.82, 14.0], [16.0, 52.0], '#2c7ea6', 'water', tile=4)
    m.dec('plane', [33.0, 1.82, -31.0], [14.0, 18.0], '#2c7ea6', 'water', tile=4)
    m.dec('plane', [-37.0, 1.82, 0.0], [6.0, 80.0], '#2c7ea6', 'water', tile=4)

    # Tàu hàng neo đậu phía Tây (boong y = 2.4m), 2 cầu thang lên boong ở đầu Nam & đầu Bắc
    m.box([-26.5, 1.2, -2.0], [13.0, 2.4, 38.0], 'metal', '#2f495c')
    m.box([-21.0, 2.8, 0.0], [0.5, 0.8, 28.0], 'metal', '#a8422b')   # Thành tàu phải (vẫn bắn/nhảy)
    m.box([-32.5, 2.8, -2.0], [0.8, 0.8, 38.0], 'metal', '#a8422b')  # Thành tàu ngoài
    # Cầu thang lên boong tàu (6 bậc x 0.4m = 2.4m)
    m.stairs(-24.5, 23.0, -1, 6, 3.6, 0.4, 1.0, 'wood', '#7d5a3a', 'z')
    m.stairs(-24.5, -27.0, 1, 6, 3.6, 0.4, 1.0, 'wood', '#7d5a3a', 'z')
    # Cabin lái tàu & container trên boong
    m.box([-29.5, 3.9, -12.0], [5.2, 3.0, 6.2], 'plaster', '#dce2e6')
    m.box([-25.0, 3.4, 5.0], [3.2, 2.0, 5.8], 'container', '#c45b2b')
    m.box([-28.5, 3.4, 12.0], [2.6, 2.0, 4.4], 'container', '#2c6e7a')
    m.dec('cyl', [-29.5, 7.0, -12.0], [0.25, 0.35, 3.4, 10], '#b83c2a', 'metal')

    # Bãi container giữa cảng (chia 3 hành lang, chặn tầm nhìn trực diện giữa 2 spawn)
    containers = [
        (-8.0, 1.3, 14.0, [2.6, 2.6, 6.2], '#2c6e7a'),
        (-11.0, 1.3, -1.0, [6.2, 2.6, 2.6], '#a84830'),
        (2.0, 1.3, 4.0, [2.6, 2.6, 6.4], '#c48d2b'),
        (2.0, 1.3, -10.0, [6.4, 2.6, 2.6], '#345275'),
        (-2.0, 1.3, 21.0, [5.8, 2.6, 2.6], '#8f462d'),
        (-13.0, 1.3, -22.0, [6.0, 2.6, 2.6], '#2e6656'),
        (12.0, 1.3, 21.0, [5.6, 2.6, 2.6], '#c48d2b'),
        (-1.5, 1.3, 14.5, [4.0, 2.6, 2.2], '#345275'),
        (4.5, 1.3, -17.5, [4.6, 2.6, 2.2], '#a84830'),
        (-5.5, 1.3, -11.5, [5.2, 2.6, 2.2], '#2c6e7a'),
    ]
    for cx, cy, cz, sz, col in containers:
        m.box([cx, cy, cz], sz, 'container', col)

    # Nhà kho Hải quan bên Đông (vào được bên trong qua 3 cửa rộng 3.2m)
    m.box([13.0, 2.1, -13.0], [0.6, 4.2, 10.0], 'plaster', '#d8d0be')  # Tường Tây (chừa lối 3.2m ở z=-6..-2.8)
    m.box([23.0, 2.1, -11.0], [0.6, 4.2, 14.0], 'plaster', '#d8d0be')  # Tường Đông
    m.box([18.0, 2.1, -18.0], [10.0, 4.2, 0.6], 'plaster', '#d8d0be')  # Tường Bắc (chừa lối phía Tây Bắc)
    m.box([15.2, 2.1, -4.0], [4.4, 4.2, 0.6], 'plaster', '#d8d0be')    # Tường Nam trái
    m.box([21.8, 2.1, -4.0], [2.6, 4.2, 0.6], 'plaster', '#d8d0be')    # Tường Nam phải (cửa rộng 3.0m ở x=17.4..20.5)
    m.box([18.0, 4.35, -11.0], [11.0, 0.3, 15.0], 'metal', '#4e6373')  # Mái nhà kho
    m.box([18.0, 0.65, -11.0], [2.4, 1.3, 1.8], 'crate', '#9b7b4c')    # Thùng hàng bên trong kho

    # Chân cần cẩu giàn đỏ (chừa hành lang đi xuyên dưới gầm)
    for lx in (5.5, 16.5):
        for lz in (-1.5, 5.5):
            m.box([lx, 3.2, lz], [1.2, 6.4, 1.2], 'metal', '#b83c2a')
    m.dec('box', [12.0, 12.0, 2.0], [24.0, 1.4, 3.0], '#c9432e', 'metal')
    m.dec('box', [12.0, 7.2, 2.0], [14.0, 0.8, 7.8], '#c9432e', 'metal')

    # Thùng gỗ & thùng phuy tạo điểm nấp tầm thấp quanh Site A & Site B
    for p, mat, col in [
        ([-13.5, 0.6, -13.0], 'crate', '#9b7b4c'),
        ([-8.5, 0.6, -17.5], 'barrel', '#2f6a4f'),
        ([14.5, 0.6, 12.0], 'crate', '#9b7b4c'),
        ([18.5, 0.6, 15.5], 'crate', '#8a6b3e'),
        ([11.0, 0.6, 10.5], 'barrel', '#b03d2a'),
        ([-5.0, 0.6, 28.5], 'barrier', '#80858a'),
        ([4.0, 0.6, -27.5], 'barrier', '#80858a'),
    ]:
        m.box(p, [1.5, 1.2, 1.5], mat, col)

    # Cây dừa & cọc neo tàu trang trí
    for px, pz in [(-16, 36), (12, 36), (20, -24), (-16, -36)]:
        m.palm(px, pz)
    for bz in range(-28, 30, 10):
        m.dec('cyl', [23.2, 2.15, bz], [0.22, 0.28, 0.7, 10], '#34383d', 'metal')
    m.dec('plane', [-11.5, 0.02, -15.5], [6.5, 6.5], '#6b7278', 'tile')
    m.dec('plane', [15.0, 0.02, 12.5], [6.5, 6.5], '#6b7278', 'tile')

    # Spawn bất đối xứng: A ở Quảng trường Hải quan Nam, B ở Bãi Cẩu Bắc
    m.set_spawns(
        [[-14, 33], [-10, 33], [-6, 33], [-2, 33], [2, 33]],
        [[-8, -34], [-3, -34], [2, -34], [7, -34], [12, -34]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "l-shaped-seaport-with-ship",
        "tacticalProfile": "hybrid-ship-deck-and-container-maze",
        "footprint": {
            "shape": "l-shaped-harbor-pier",
            "width": 80,
            "depth": 80,
            "areaRatio": 0.66,
            "polygon": [[-34, -40], [26, -40], [26, -22], [24, -12], [24, 40], [-34, 40]],
            "carvedZones": ["East Harbor Water Basin", "West Ship Channel"],
        },
        "bombSites": [
            {"id": "A", "name": "Bến tàu hàng Tây", "x": -11.5, "y": 0.0, "z": -15.5, "radius": 4.6},
            {"id": "B", "name": "Bãi Container Đông", "x": 16.0, "y": 0.0, "z": 8.5, "radius": 4.6},
        ],
        "routes": [
            {"id": "ship_deck", "name": "Boong tàu hàng Tây", "laneType": "vertical", "lengthM": 54, "minWidthM": 3.6, "maxElevationM": 2.4,
             "waypoints": [[-14, 0, 31], [-24.5, 0, 23], [-24.5, 2.4, 0], [-24.5, 0, -27], [-12, 0, -16]]},
            {"id": "mid_containers", "name": "Mê cung Container Trung tâm", "laneType": "mid", "lengthM": 64, "minWidthM": 3.4, "maxElevationM": 0.0,
             "waypoints": [[-6, 0, 32], [-4, 0, 12], [-3, 0, -4], [0, 0, -18], [2, 0, -32]]},
            {"id": "customs_warehouse", "name": "Nhà kho Hải quan Đông", "laneType": "flank", "lengthM": 58, "minWidthM": 3.0, "maxElevationM": 0.0,
             "waypoints": [[10, 0, -32], [18, 0, -18], [18, 0, -10], [18, 0, -4], [15, 0, 12]]},
            {"id": "crane_apron", "name": "Hành lang dưới cần cẩu", "laneType": "main", "lengthM": 44, "minWidthM": 4.5, "maxElevationM": 0.0,
             "waypoints": [[2, 0, 32], [11, 0, 14], [11, 0, 2], [9, 0, -14]]},
        ],
        "elevationZones": [
            {"id": "cargo_ship_deck", "elevationM": 2.4, "desc": "Boong tàu hàng kiểm soát Bến Tây và Mid"},
        ],
        "ambushSpots": [[-24.5, 2.4, -4], [18, 0, -10], [-7, 0, 7], [11, 0, 16]],
        "chokePoints": [[-24.5, 19], [-24.5, -23], [19, -4], [-3, 4]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Staggered Container Stacks"},
            {"from": "ship_deck", "to": "siteA", "maxRangeM": 22},
        ],
        "landmarks": ["Docked Cargo Ship", "Red Gantry Crane", "Customs House", "Container Maze"],
    })
    return m


# ==============================================================================
# 3. HOIAN - PHỐ CỔ HỘI AN (Làm lại toàn diện)
# ==============================================================================
def build_hoian():
    theme = {
        "kind": "hoian",
        "ambient": ["lanterns", "mist"],
        "ground": {"kind": "tile", "c": "#9c8f78"},
        "fog": "#d9c9af",
        "fogNear": 55,
        "fogFar": 210,
        "sky": {"top": "#3e6b9c", "mid": "#9ab3c7", "horizon": "#ebd4b3"},
        "wet": 0.4,
        "sunDir": [-0.45, 0.72, -0.32],
        "sunColor": "#ffdca8",
        "sunI": 3.1,
        "hemi": ["#dfd3c0", "#72644f"],
    }
    m = MapBuilder(
        'hoian',
        'Phố cổ Hội An',
        74,
        'Phố cổ · Hẻm & Chùa Cầu',
        'Khu phố cổ bị chia đôi bởi dòng sông Thu Bồn: qua cầu Chùa Cầu phía Tây, cầu Đá giữa phố hay cầu Gỗ phía Đông; hai dãy nhà ống 2 tầng nối nhau bằng cầu ban công.',
        theme,
        wall_m='plaster',
        wall_c='#d1a545',
        wall_h=5.5,
        indoor=False,
    )

    # Khối nhà cổ bo góc Tây Bắc & Đông Nam
    m.box([-33.0, 2.8, -33.0], [8.0, 5.6, 8.0], 'plaster', '#cfa140')
    m.box([33.0, 2.8, 33.0], [8.0, 5.6, 8.0], 'plaster', '#cfa140')

    # Kênh sông cắt ngang (z = -2..2), chừa 3 cây cầu rộng 5.4m tại x = -22, 0, +22
    for x0, x1 in [(-37.0, -24.7), (-19.3, -2.7), (2.7, 19.3), (24.7, 37.0)]:
        w = x1 - x0
        m.box([(x0 + x1) * 0.5, 0.55, 0.0], [w, 1.1, 4.4], 'water', '#337a80')
        m.dec('plane', [(x0 + x1) * 0.5, 1.12, 0.0], [w, 4.4], '#3d8e94', 'water', tile=3)

    # Cầu 1: Chùa Cầu phía Tây (x = -22, rộng 5.4m, lan can + mái ngói cong)
    m.box([-24.6, 0.65, 0.0], [0.4, 1.3, 5.6], 'wood', '#7a3324')
    m.box([-19.4, 0.65, 0.0], [0.4, 1.3, 5.6], 'wood', '#7a3324')
    m.dec('box', [-22.0, 3.6, 0.0], [5.8, 0.35, 6.2], '#6e3424', 'wood')
    m.dec('prism', [-22.0, 4.55, 0.0], [6.2, 1.6, 6.6], '#592e25', 'stone', r=[0, math.pi / 2, 0])

    # Cầu 2: Cầu đá trung tâm (x = 0)
    m.box([-2.6, 0.55, 0.0], [0.35, 1.1, 5.0], 'stone', '#8f8878')
    m.box([2.6, 0.55, 0.0], [0.35, 1.1, 5.0], 'stone', '#8f8878')

    # Cầu 3: Cầu gỗ chợ Đông (x = +22)
    m.box([19.4, 0.55, 0.0], [0.3, 1.1, 4.8], 'wood', '#7d5634')
    m.box([24.6, 0.55, 0.0], [0.3, 1.1, 4.8], 'wood', '#7d5634')

    # Hai nhà ống 2 tầng hai bên phố giữa (z = 8..16, x = -9.5..-3.5 và +3.5..+9.5) + cầu ban công nối ở y = 3.2m
    def tube_house_2f(cx, side_sign):
        # Tường ngoài, chừa cửa vào rộng 2.8m ở mặt đường x và mặt Nam
        m.box([cx - 3.0 * side_sign, 2.5, 12.0], [0.5, 5.0, 8.4], 'plaster', '#d8aa44')  # tường hông ngoài
        m.box([cx + 3.0 * side_sign, 2.5, 8.6], [0.5, 5.0, 1.6], 'plaster', '#d8aa44')   # tường phố giữa (chừa cửa z=9.4..13.0)
        m.box([cx + 3.0 * side_sign, 2.5, 14.6], [0.5, 5.0, 3.2], 'plaster', '#d8aa44')
        m.box([cx, 2.5, 7.8], [6.0, 5.0, 0.5], 'plaster', '#d8aa44')                     # tường Bắc hướng sông
        # Sàn tầng 2 (y = 3.2m), chừa ô cầu thang phía Nam
        m.box([cx, 3.05, 10.6], [5.4, 0.3, 5.0], 'wood', '#734b2a')
        # Cầu thang lên tầng 2 từ phía Nam (z = 21 -> 13, 8 bậc x 0.4m = 3.2m)
        m.stairs(cx, 21.1, -1, 8, 2.6, 0.4, 1.0, 'wood', '#7e5532', 'z')
        m.dec('prism', [cx, 5.7, 12.0], [6.8, 1.6, 9.2], '#5e3429', 'stone')

    tube_house_2f(-7.2, 1)
    tube_house_2f(7.2, -1)
    # Cầu ban công gỗ bắc ngang phố giữa tại y = 3.2m (dưới gầm cao 2.9m đi qua thoải mái)
    m.box([0.0, 3.05, 10.6], [9.4, 0.3, 2.8], 'wood', '#7a4e2c')
    m.box([0.0, 3.55, 9.3], [9.4, 0.8, 0.2], 'wood', '#5c371d')

    # Các dãy nhà cổ zic-zac tạo hẻm hẹp & góc phục kích
    houses = [
        (-28.0, -18.0, [5.0, 5.0, 9.0]),
        (-13.0, -17.0, [4.6, 5.0, 8.5]),
        (-28.0, 14.0, [5.5, 5.0, 11.0]),
        (-15.5, 19.0, [5.2, 5.0, 5.0]),
        (14.0, -17.0, [5.2, 5.0, 8.8]),
        (28.0, -15.0, [5.4, 5.0, 10.0]),
        (28.5, 14.0, [5.0, 5.0, 9.0]),
        (0.0, -21.0, [7.2, 4.6, 4.4]),   # Đình nhỏ Bắc chặn tầm nhìn spawn-to-spawn
    ]
    for hx, hz, hs in houses:
        m.box([hx, hs[1] * 0.5, hz], hs, 'plaster', '#d4a33f')
        m.dec('prism', [hx, hs[1] + 0.85, hz], [hs[0] + 0.8, 1.7, hs[2] + 0.8], '#5e3429', 'stone')

    # Quầy hàng gỗ, sạp vải & thùng hàng che chắn quanh Site A & Site B
    for p, s, mat, col in [
        ([-21.0, 0.65, -13.5], [2.6, 1.3, 1.4], 'wood', '#7c5330'),
        ([-17.5, 0.65, -9.5], [1.4, 1.3, 2.6], 'crate', '#8f7248'),
        ([18.5, 0.65, 12.5], [2.6, 1.3, 1.4], 'wood', '#7c5330'),
        ([15.5, 0.65, 17.0], [1.4, 1.3, 2.4], 'crate', '#8f7248'),
        ([-8.5, 0.6, -7.5], [2.4, 1.2, 1.2], 'stone', '#8f8878'),
        ([8.5, 0.6, -7.5], [2.4, 1.2, 1.2], 'stone', '#8f8878'),
        ([-14.0, 0.6, 7.0], [1.6, 1.2, 1.6], 'crate', '#8a6b3e'),
        ([0.0, 1.4, -7.5], [7.2, 2.8, 2.0], 'plaster', '#d4a33f'),
        ([12.5, 1.4, -5.5], [5.4, 2.8, 2.0], 'wood', '#7a5230'),
        ([-12.5, 1.4, -7.5], [4.6, 2.8, 2.0], 'wood', '#7a5230'),
    ]:
        m.box(p, s, mat, col)

    # Dây đèn lồng Hội An & thuyền gỗ trên kênh
    lantern_colors = ['#d93829', '#e8a225', '#2a8c6a', '#d94e7a']
    for row_z in (-10.0, 5.5, 22.0):
        m.dec('seg', [0, 0, 0], [0.04], '#2a221c', 'metal', a=[-24, 4.4, row_z], b=[24, 4.4, row_z])
        for i, lx in enumerate(range(-18, 20, 6)):
            m.dec('sphere', [lx, 4.15, row_z], [0.28], lantern_colors[i % len(lantern_colors)], 'plaster')
    m.dec('box', [-10.0, 1.28, 0.0], [4.2, 0.45, 1.3], '#6b4423', 'wood')
    m.dec('box', [11.0, 1.28, 0.0], [4.2, 0.45, 1.3], '#6b4423', 'wood')
    for tx, tz in [(-31, 28), (31, -28), (-2, -31), (4, 31)]:
        m.tree(tx, tz, 3.2, '#4e7a3a', 1.5)

    # Spawn bất đối xứng: A ở Quảng trường Đèn lồng Đông-Nam, B ở Sân Đình Tây-Bắc
    m.set_spawns(
        [[10, 30], [14, 30], [18, 30], [22, 30], [26, 30]],
        [[-26, -30], [-22, -30], [-18, -30], [-14, -30], [-10, -30]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "canal-bisected-ancient-town",
        "tacticalProfile": "tight-alley-ambush-and-bridge-control",
        "footprint": {
            "shape": "canal-old-quarter",
            "width": 74,
            "depth": 74,
            "areaRatio": 0.72,
            "polygon": [[-29, -37], [37, -37], [37, 29], [29, 29], [29, 37], [-37, 37], [-37, -29], [-29, -29]],
            "carvedZones": ["Thu Bon River Canal", "NW & SE Corner Houses"],
        },
        "bombSites": [
            {"id": "A", "name": "Sân Đình Chùa Cầu", "x": -18.5, "y": 0.0, "z": -13.0, "radius": 4.5},
            {"id": "B", "name": "Chợ Đèn Lồng Đông", "x": 19.0, "y": 0.0, "z": 15.5, "radius": 4.5},
        ],
        "routes": [
            {"id": "chua_cau_west", "name": "Cầu Chùa Cầu – Sân Đình A", "laneType": "main", "lengthM": 58, "minWidthM": 3.4, "maxElevationM": 0.0,
             "waypoints": [[14, 0, 30], [-22, 0, 22], [-22, 0, 0], [-20.5, 0, -12.5]]},
            {"id": "mid_stone_bridge", "name": "Phố Giữa & Cầu Đá", "laneType": "mid", "lengthM": 64, "minWidthM": 3.6, "maxElevationM": 0.0,
             "waypoints": [[10, 0, 28], [0, 0, 12], [0, 0, 0], [-4, 0, -12], [-14, 0, -28]]},
            {"id": "balcony_bridge", "name": "Cầu Ban Công Nhà Cổ Tầng 2", "laneType": "vertical", "lengthM": 40, "minWidthM": 2.6, "maxElevationM": 3.2,
             "waypoints": [[7.2, 0, 22], [7.2, 3.2, 10.6], [-7.2, 3.2, 10.6], [-7.2, 0, 22]]},
            {"id": "east_silk_alley", "name": "Hẻm Lụa Đông – Cầu Gỗ", "laneType": "flank", "lengthM": 56, "minWidthM": 3.2, "maxElevationM": 0.0,
             "waypoints": [[-14, 0, -28], [18, 0, -24], [22, 0, 0], [18, 0, 14]]},
        ],
        "elevationZones": [
            {"id": "tube_house_balcony", "elevationM": 3.2, "desc": "Tầng 2 hai dãy nhà cổ và cầu ban công bắc ngang phố"},
        ],
        "ambushSpots": [[-7.2, 3.2, 10.6], [7.2, 3.2, 10.6], [-22, 0, 0], [21, 0, -10]],
        "chokePoints": [[-22, 0], [0, 0], [22, 0], [0, 11]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "North Shrine + Tube Houses"},
            {"from": "balcony_bridge", "to": "mid_stone_bridge", "maxRangeM": 24},
        ],
        "landmarks": ["Japanese Covered Bridge (Chùa Cầu)", "2-Story Tube House Balcony", "Lantern Canopies", "River Sampans"],
    })
    return m


# ==============================================================================
# 4. ICELAND - CĂN CỨ TUYẾT ICELAND (Làm lại toàn diện)
# ==============================================================================
def build_iceland():
    theme = {
        "kind": "snow",
        "ambient": ["snow"],
        "ground": {"kind": "snow", "c": "#dce7ef"},
        "fog": "#bfd2e0",
        "fogNear": 40,
        "fogFar": 175,
        "sky": {"top": "#4c7299", "mid": "#9cb9d1", "horizon": "#dfe9f0"},
        "wet": 0.25,
        "sunDir": [-0.3, 0.58, -0.45],
        "sunColor": "#e8f2ff",
        "sunI": 2.9,
        "hemi": ["#d8e6f2", "#708294"],
    }
    m = MapBuilder(
        'iceland',
        'Căn cứ tuyết Iceland',
        82,
        'Bắc cực · Hầm ngầm & Đài radar',
        'Căn cứ nghiên cứu Bắc Cực: nhà kho đông lạnh phía Tây, boong-ke chỉ huy 2 tầng ở giữa có cầu thang lên đài quan sát, và hào băng đánh vòng phía Đông.',
        theme,
        wall_m='stone',
        wall_c='#556270',
        wall_h=6.5,
        indoor=False,
    )

    # Vách đá bazan gồ ghề cắt góc địa hình tự nhiên bất đối xứng
    m.box([-35.0, 3.5, -34.0], [12.0, 7.0, 14.0], 'stone', '#434d58')
    m.box([35.0, 3.5, 34.0], [12.0, 7.0, 14.0], 'stone', '#434d58')
    m.box([-36.0, 2.5, 14.0], [10.0, 5.0, 16.0], 'stone', '#4e5964')

    # Nhà kho Đông lạnh Tây (vào qua 2 cửa rộng 3.4m ở Bắc & Nam, cửa hông 3.2m về Mid)
    m.box([-29.5, 2.5, -10.0], [1.2, 5.0, 24.0], 'metal', '#5d7385')  # Tường Tây
    m.box([-11.5, 2.5, -17.0], [1.2, 5.0, 10.0], 'metal', '#5d7385')  # Tường Đông Bắc
    m.box([-11.5, 2.5, -2.0], [1.2, 5.0, 8.0], 'metal', '#5d7385')    # Tường Đông Nam (chừa cửa 4.0m ra Mid ở z=-12..-8)
    m.box([-25.0, 2.5, -22.0], [8.0, 5.0, 1.2], 'metal', '#5d7385')   # Đầu Bắc trái (cửa rộng 4.5m ở x=-21..-16.5)
    m.box([-14.0, 2.5, -22.0], [4.5, 5.0, 1.2], 'metal', '#5d7385')
    m.box([-25.0, 2.5, 2.0], [8.0, 5.0, 1.2], 'metal', '#5d7385')     # Đầu Nam trái (cửa rộng 4.5m)
    m.box([-14.0, 2.5, 2.0], [4.5, 5.0, 1.2], 'metal', '#5d7385')
    m.box([-20.5, 5.2, -10.0], [19.0, 0.4, 25.0], 'metal', '#708496') # Mái kho
    m.dec('prism', [-20.5, 6.6, -10.0], [20.0, 2.4, 26.0], '#899fb0', 'metal', r=[0, math.pi / 2, 0])
    # Bồn khí lạnh trong kho
    for cz in (-15.5, -5.5):
        m.box([-22.5, 1.2, cz], [2.4, 2.4, 2.4], 'metal', '#8cb4c9')
        m.dec('cyl', [-22.5, 2.5, cz], [1.0, 1.0, 2.4, 14], '#a8d1e6', 'metal')

    # Boong-ke chỉ huy trung tâm (x = -5..7, z = -7..7) có đường đi xuyên + cầu thang lên sân quan sát y = 3.2m
    m.box([-4.5, 2.0, 0.0], [2.4, 4.0, 14.0], 'stone', '#626d78')
    m.box([6.5, 2.0, 0.0], [2.4, 4.0, 14.0], 'stone', '#626d78')
    # Sàn trên boong-ke (y = 3.2m, gầm cao 2.9m đi xuyên qua được theo trục Bắc-Nam!)
    m.box([1.0, 3.05, 0.0], [8.8, 0.3, 14.0], 'stone', '#788490')
    m.box([1.0, 3.65, 6.8], [5.0, 0.9, 0.4], 'stone', '#8a97a3')   # Bức tường thấp phía Nam sân thượng
    m.box([1.0, 3.65, -6.8], [5.0, 0.9, 0.4], 'stone', '#8a97a3')  # Bức tường thấp phía Bắc sân thượng
    # Cầu thang lên sân thượng từ hướng Đông-Nam & Tây-Bắc (8 bậc x 0.4m = 3.2m)
    m.stairs(1.0, 15.0, -1, 8, 3.4, 0.4, 1.0, 'stone', '#75828f', 'z')
    m.stairs(1.0, -15.0, 1, 8, 3.4, 0.4, 1.0, 'stone', '#75828f', 'z')

    # Hào băng & dãy đá bazan phía Đông (lối vòng bảo vệ Site B)
    m.box([15.5, 1.6, -10.0], [2.4, 3.2, 14.0], 'stone', '#4c5763')
    m.box([28.5, 1.8, -14.0], [3.2, 3.6, 16.0], 'stone', '#46515c')
    m.box([29.5, 1.6, 8.0], [3.0, 3.2, 12.0], 'stone', '#4c5763')
    m.box([21.5, 0.85, 4.0], [4.2, 1.7, 2.2], 'barrier', '#b9ccd9')
    m.box([22.0, 0.85, 21.0], [4.6, 1.7, 2.2], 'barrier', '#b9ccd9')

    # Vật cản & công sự quanh 2 khu vực bom
    for p, s, mat, col in [
        ([-17.0, 0.7, -14.0], [2.6, 1.4, 1.6], 'crate', '#b3702d'),
        ([-14.5, 0.6, -9.5], [1.4, 1.2, 1.4], 'barrel', '#c9492c'),
        ([19.5, 0.75, 12.0], [3.0, 1.5, 1.8], 'crate', '#b3702d'),
        ([23.5, 0.7, 15.5], [1.6, 1.4, 2.6], 'container', '#3c6278'),
        ([-10.0, 0.8, 18.0], [4.4, 1.6, 1.8], 'barrier', '#788490'),
        ([11.0, 0.8, -20.0], [4.4, 1.6, 1.8], 'barrier', '#788490'),
    ]:
        m.box(p, s, mat, col)

    # Đài Radar mái vòm trắc địa, Bãi trực thăng H & Xe trượt tuyết cam
    m.box([10.0, 2.4, -30.0], [5.4, 4.8, 5.4], 'stone', '#6f7c8a')
    m.dec('sphere', [10.0, 6.2, -30.0], [3.2], '#eef5fa', 'plaster')
    m.dec('plane', [20.0, 0.02, 12.0], [9.0, 9.0], '#4a545e', 'stone')
    m.dec('box', [20.0, 0.04, 12.0], [4.5, 0.03, 0.7], '#e6b832', 'plaster')
    m.dec('box', [18.1, 0.04, 12.0], [0.7, 0.03, 5.0], '#e6b832', 'plaster')
    m.dec('box', [21.9, 0.04, 12.0], [0.7, 0.03, 5.0], '#e6b832', 'plaster')
    m.box([-24.0, 1.1, 22.0], [3.0, 2.2, 5.2], 'container', '#d4622a')  # Xe trượt tuyết cam
    for mx, mz, rad, h in [(-48, -32, 12, 20), (48, 32, 13, 22), (0, -52, 16, 26), (-48, 30, 11, 18), (48, -30, 12, 19)]:
        m.dec('cone', [mx, h * 0.5, mz], [rad, h], '#5b6875', 'stone', seg=7)

    # Spawn bất đối xứng: A ở Bãi xe tuyết Tây Nam, B ở Cổng Trực thăng Đông Bắc
    m.set_spawns(
        [[-22, 34], [-18, 34], [-14, 34], [-10, 34], [-6, 34]],
        [[6, -34], [10, -34], [14, -34], [18, -34], [22, -34]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "arctic-research-bunker-compound",
        "tacticalProfile": "mid-bunker-control-and-gorge-flank",
        "footprint": {
            "shape": "arctic-mountain-compound",
            "width": 82,
            "depth": 82,
            "areaRatio": 0.68,
            "polygon": [[-28, -41], [41, -41], [41, 26], [28, 26], [28, 41], [-41, 41], [-41, 22], [-30, 6], [-30, -28]],
            "carvedZones": ["NW Glacial Cliff", "SE Basalt Ridge", "West Cliff Shelf"],
        },
        "bombSites": [
            {"id": "A", "name": "Nhà kho Đông lạnh Tây", "x": -18.5, "y": 0.0, "z": -12.0, "radius": 4.6},
            {"id": "B", "name": "Bãi trực thăng Đông", "x": 20.0, "y": 0.0, "z": 8.5, "radius": 4.6},
        ],
        "routes": [
            {"id": "cold_hangar", "name": "Nhà kho Đông lạnh – Khu A", "laneType": "main", "lengthM": 52, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-16, 0, 34], [-18, 0, 12], [-18.5, 0, -2], [-18.5, 0, -12]]},
            {"id": "bunker_tunnel", "name": "Đường hầm Boong-ke Trung tâm", "laneType": "mid", "lengthM": 68, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-12, 0, 30], [1, 0, 16], [1, 0, 0], [1, 0, -16], [12, 0, -30]]},
            {"id": "bunker_roof", "name": "Đài quan sát nóc Boong-ke", "laneType": "vertical", "lengthM": 32, "minWidthM": 3.4, "maxElevationM": 3.2,
             "waypoints": [[1, 0, 15], [1, 3.2, 0], [1, 0, -15]]},
            {"id": "east_gorge", "name": "Hào băng & Hẻm đá Đông", "laneType": "flank", "lengthM": 56, "minWidthM": 3.6, "maxElevationM": 0.0,
             "waypoints": [[16, 0, -34], [22, 0, -14], [22, 0, 2], [20, 0, 12]]},
        ],
        "elevationZones": [
            {"id": "bunker_observation_deck", "elevationM": 3.2, "desc": "Nóc Boong-ke chỉ huy nhìn bao quát Mid và đường vào B"},
        ],
        "ambushSpots": [[1, 3.2, 0], [-14.5, 0, -10], [22, 0, -4], [24, 0, 16]],
        "chokePoints": [[-18.5, 2], [-11.5, -10], [1, 0], [22, -10]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Central Command Bunker"},
            {"from": "bunker_roof", "to": "siteB", "maxRangeM": 26},
        ],
        "landmarks": ["Geodesic Radar Dome", "Cold Storage Hangar", "Orange Snowcat", "Helipad H"],
    })
    return m


# ==============================================================================
# KIỂM TRA & XUẤT FILE (JSON đồng bộ client/server + Map Pack SDK)
# ==============================================================================
def validate_basic(m):
    d = m.data()
    boxes = d['boxes']
    half = m.size / 2.0
    bad_spawns = 0
    for team in ('A', 'B'):
        for (x, z) in d['spawns'][team]['points']:
            pb = {'p': [x, 0.9, z], 's': [0.85, 1.8, 0.85]}
            for b in boxes:
                if all(abs(pb['p'][i] - b['p'][i]) < (pb['s'][i] + b['s'][i]) / 2 - 1e-6 for i in range(3)):
                    print(f'  SPAWN BLOCKED {m.id} {team} ({x},{z}) by {b}')
                    bad_spawns += 1

    # Kiểm tra NavGrid 0.5m ở mặt đất + đường vào 2 Bomb Site
    N = int(m.size * 2)
    R = 0.42
    obs = [
        (b['p'][0] - b['s'][0] / 2 - R, b['p'][0] + b['s'][0] / 2 + R,
         b['p'][2] - b['s'][2] / 2 - R, b['p'][2] + b['s'][2] / 2 + R)
        for b in boxes
        if b['p'][1] + b['s'][1] / 2 > 0.45 and b['p'][1] - b['s'][1] / 2 < 1.8
    ]

    def blocked(x, z):
        for (x0, x1, z0, z1) in obs:
            if x0 < x < x1 and z0 < z < z1:
                return True
        return False

    def cell(x, z):
        return (int(round((x + half) * 2)), int(round((z + half) * 2)))

    start = cell(*d['spawns']['A']['points'][2])
    goal = cell(*d['spawns']['B']['points'][2])
    site_a = cell(d['bombSites'][0]['x'], d['bombSites'][0]['z'])
    site_b = cell(d['bombSites'][1]['x'], d['bombSites'][1]['z'])
    seen = {start}
    q = collections.deque([start])
    while q:
        cx, cz = q.popleft()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if (nx, nz) in seen or not (0 <= nx <= N and 0 <= nz <= N):
                continue
            if blocked(nx / 2 - half, nz / 2 - half):
                continue
            seen.add((nx, nz))
            q.append((nx, nz))
    ok_ab = goal in seen
    ok_sites = True
    for s in d.get('bombSites', []):
        if (s.get('y', 0) or 0) <= 0.2:
            if cell(s['x'], s['z']) not in seen:
                ok_sites = False
    los_cnt = len(exposed_spawn_los_pairs(boxes, d['spawns']))
    out = [b for b in boxes[4:] if abs(b['p'][0]) + b['s'][0] / 2 > half + 0.01 or abs(b['p'][2]) + b['s'][2] / 2 > half + 0.01]
    print(f'  [{m.id:10s}] boxes={len(boxes):3d}, decor={len(m.decor):3d}, A->B={ok_ab}, sites={ok_sites}, LOS={los_cnt}, badSpawns={bad_spawns}, oob={len(out)}')
    return ok_ab and ok_sites and los_cnt == 0 and bad_spawns == 0 and not out


def export_pack(m):
    d = m.data()
    pack_dir = os.path.join(PACKS_DIR, m.id)
    os.makedirs(pack_dir, exist_ok=True)

    # 1. map.json (Map Pack SDK manifest + blueprint ref)
    ambient = d['theme'].get('ambient', [])
    manifest = {
        "id": m.id,
        "name": m.name,
        "version": "2.0.0",
        "author": "AHIHI Studio",
        "description": m.desc,
        "environment": d['theme'].get('kind', 'city'),
        "recommendedPlayers": 10,
        "assets": {
            "scene": "scene.glb",
            "collision": "collision.glb",
            "preview": None,
        },
        "spawnPoints": "spawns.json",
        "lighting": "lighting.json",
        "blueprint": "blueprint.json",
        "settings": {
            "environment": d['theme'].get('kind', 'city'),
            "fog": bool(d['theme'].get('fog')),
            "weather": "rain" if "rain" in ambient else ("snow" if "snow" in ambient else "clear"),
            "shadows": True,
            "indoor": bool(m.indoor),
        },
        "features": {
            "rain": "rain" in ambient,
            "wind": True,
            "dust": "sand" in ambient,
            "fog": bool(d['theme'].get('fog')),
        },
        "performance": {
            "recommendedQuality": "balanced",
            "maxVisibleEffects": 80,
        },
        "tactical": {
            "footprintShape": m.footprint.get('shape'),
            "routeCount": len(m.blueprint.get('routes', [])),
            "bombSites": m.bomb_sites,
        },
    }
    with open(os.path.join(pack_dir, 'map.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    # 2. blueprint.json
    with open(os.path.join(pack_dir, 'blueprint.json'), 'w', encoding='utf-8') as f:
        json.dump(m.blueprint, f, ensure_ascii=False, indent=2)

    # 3. spawns.json
    spawns_pack = {
        "teamA": [{"id": f"a_{i+1}", "position": [pt[0], 0, pt[1]], "rotation": round(math.degrees(m.sp['A']['yaw']), 1)}
                  for i, pt in enumerate(m.sp['A']['points'])],
        "teamB": [{"id": f"b_{i+1}", "position": [pt[0], 0, pt[1]], "rotation": round(math.degrees(m.sp['B']['yaw']), 1)}
                  for i, pt in enumerate(m.sp['B']['points'])],
    }
    with open(os.path.join(pack_dir, 'spawns.json'), 'w', encoding='utf-8') as f:
        json.dump(spawns_pack, f, ensure_ascii=False, indent=2)

    # 4. lighting.json
    lighting_pack = {
        "ambientIntensity": 1.05,
        "sunIntensity": d['theme'].get('sunI', 3.0),
        "sunColor": d['theme'].get('sunColor', '#fff0d8'),
        "sunDirection": d['theme'].get('sunDir', [-0.4, 0.8, -0.3]),
        "fog": {
            "enabled": True,
            "color": d['theme'].get('fog', '#9db4c8'),
            "near": d['theme'].get('fogNear', 60),
            "far": d['theme'].get('fogFar', 220),
        },
        "shadows": True,
        "sky": d['theme'].get('sky', {}),
    }
    with open(os.path.join(pack_dir, 'lighting.json'), 'w', encoding='utf-8') as f:
        json.dump(lighting_pack, f, ensure_ascii=False, indent=2)

    # 5. collision.glb (từ boxes)
    col_meshes = [{'kind': 'box', 'p': b['p'], 's': b['s'], 'c': b['c'], 'm': b['m']} for b in d['boxes']]
    write_glb(os.path.join(pack_dir, 'collision.glb'), col_meshes)

    # 6. scene.glb (mặt đất + boxes + decor)
    scene_meshes = [{'kind': 'box', 'p': [0, -0.05, 0], 's': [m.size, 0.1, m.size],
                     'c': d['theme'].get('ground', {}).get('c', '#444444'), 'm': d['theme'].get('ground', {}).get('kind', 'stone')}]
    scene_meshes.extend(col_meshes)
    for dec in d['decor']:
        k = dec.get('k')
        if k == 'box':
            scene_meshes.append({'kind': 'box', 'p': dec['p'], 's': dec['s'], 'c': dec.get('c', '#888'), 'm': dec.get('m', 'plaster')})
        elif k == 'prism':
            ry = dec.get('r', [0, 0, 0])[1] if dec.get('r') else 0.0
            scene_meshes.append({'kind': 'prism', 'p': dec['p'], 's': dec['s'], 'c': dec.get('c', '#888'), 'm': dec.get('m', 'stone'), 'ry': ry})
        elif k == 'cyl':
            r0, r1, h = dec['s'][0], dec['s'][1], dec['s'][2]
            w = max(r0, r1) * 2.0
            scene_meshes.append({'kind': 'box', 'p': dec['p'], 's': [w, h, w], 'c': dec.get('c', '#888'), 'm': dec.get('m', 'metal')})
        elif k == 'cone':
            w = dec['s'][0] * 1.6
            h = dec['s'][1]
            scene_meshes.append({'kind': 'prism', 'p': dec['p'], 's': [w, h, w], 'c': dec.get('c', '#888'), 'm': dec.get('m', 'stone')})
    write_glb(os.path.join(pack_dir, 'scene.glb'), scene_meshes)


def main():
    os.makedirs(SERVER_MAPS, exist_ok=True)
    os.makedirs(CLIENT_MAPS, exist_ok=True)
    os.makedirs(PACKS_DIR, exist_ok=True)

    builders = (
        build_factory,
        build_nhatrang,
        build_hoian,
        build_iceland,
        lambda: build_subway(MapBuilder),
        lambda: build_cargoship(MapBuilder),
        lambda: build_saigon(MapBuilder),
        lambda: build_sapa(MapBuilder),
        lambda: build_angkor(MapBuilder),
    )
    all_ok = True
    for fn in builders:
        m = fn()
        ok = validate_basic(m)
        all_ok &= ok
        raw_json = json.dumps(m.data(), ensure_ascii=False, separators=(',', ':'))
        for folder in (SERVER_MAPS, CLIENT_MAPS):
            with open(os.path.join(folder, f'{m.id}.json'), 'w', encoding='utf-8') as f:
                f.write(raw_json)
        export_pack(m)
    upgrade_special_test_maps(SERVER_MAPS, CLIENT_MAPS)
    upgrade_remaining_standard_maps(SERVER_MAPS, CLIENT_MAPS)
    print('OVERHAUL EXPORT:', 'OK' if all_ok else 'FAILED')
    if not all_ok:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
