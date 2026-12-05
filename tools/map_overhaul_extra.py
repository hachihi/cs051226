#!/usr/bin/env python3
"""
Extra Map Builders & Universal LOS=0 Overhaul Pass for AHIHI CS.
Covers:
  - subway (NEW - Indoor Metro Station CQC Multi-Level)
  - cargoship (NEW - Military Cargo Ship Multi-Level Deck & Hold)
  - saigon (Overhaul - Modern Urban 3-Lane + Office Lobby + 2F Scaffolding)
  - sapa (Overhaul - Mountain Village Terraces + Suspension Catwalk + Bell Tower)
  - angkor (Overhaul - Jungle Temple Central Courtyard + Stone Galleries)
  - bridge, giza, greatwall, warehouse (Tactical LOS=0 + Blueprints preserving all test routes)
  - All remaining 17 standard maps (Theme-matched LOS=0 blockers + cover + props + bombSites)
"""
import collections
import json
import math
import os


def ray_box_hit(origin, direction, box, max_dist):
    """Exact slab ray-box intersection matching server/src/game/map.js rayBoxes()."""
    ox, oy, oz = origin
    dx, dy, dz = direction
    px, py, pz = box['p']
    sx, sy, sz = box['s']
    bmin = (px - sx * 0.5, py - sy * 0.5, pz - sz * 0.5)
    bmax = (px + sx * 0.5, py + sy * 0.5, pz + sz * 0.5)
    tmin = 0.0
    tmax = max_dist
    for o, d, mn, mx in ((ox, dx, bmin[0], bmax[0]), (oy, dy, bmin[1], bmax[1]), (oz, dz, bmin[2], bmax[2])):
        if abs(d) < 1e-8:
            if o < mn or o > mx:
                return None
        else:
            inv = 1.0 / d
            t1 = (mn - o) * inv
            t2 = (mx - o) * inv
            if t1 > t2:
                t1, t2 = t2, t1
            tmin = max(tmin, t1)
            tmax = min(tmax, t2)
            if tmin > tmax:
                return None
    return tmin if tmin >= 0.0 else None


def exposed_spawn_los_pairs(boxes, spawns, eye_y=1.6):
    """Returns list of (a_pt, b_pt) pairs that have unblocked eye-height LOS."""
    pts_a = spawns['A']['points']
    pts_b = spawns['B']['points']
    exposed = []
    for a in pts_a:
        for b in pts_b:
            ox, oy, oz = a[0], eye_y, a[1]
            dx, dz = b[0] - ox, b[1] - oz
            dist = math.hypot(dx, dz)
            if dist < 1e-4:
                continue
            dd = (dx / dist, 0.0, dz / dist)
            best = float('inf')
            for box in boxes:
                t = ray_box_hit((ox, oy, oz), dd, box, dist)
                if t is not None and t < best:
                    best = t
            if not math.isfinite(best) or best > dist - 0.5:
                exposed.append((a, b))
    return exposed


def is_walkable_2d(boxes, size, x, z, r=0.48):
    half = size * 0.5 - 1.2
    if abs(x) > half or abs(z) > half:
        return False
    for b in boxes:
        top = b['p'][1] + b['s'][1] * 0.5
        bot = b['p'][1] - b['s'][1] * 0.5
        if top > 0.45 and bot < 1.85:
            if abs(x - b['p'][0]) < b['s'][0] * 0.5 + r and abs(z - b['p'][2]) < b['s'][2] * 0.5 + r:
                return False
    return True


def find_clear_point(boxes, size, target_x, target_z, spawns):
    """Finds nearest walkable point (y=0) clear of obstacles and spawn points."""
    all_sp = spawns['A']['points'] + spawns['B']['points']
    for rad in [0.0, 1.5, 3.0, 4.5, 6.0, 8.0, 10.0]:
        steps = 1 if rad == 0 else 16
        for k in range(steps):
            ang = 2 * math.pi * k / steps
            cx = round(target_x + math.cos(ang) * rad, 1)
            cz = round(target_z + math.sin(ang) * rad, 1)
            if not is_walkable_2d(boxes, size, cx, cz, 0.7):
                continue
            if any(math.hypot(cx - sx, cz - sz) < 5.0 for sx, sz in all_sp):
                continue
            return cx, cz
    return target_x, target_z


# ==============================================================================
# 5. SUBWAY - NHÀ GA TÀU ĐIỆN NGẦM (Map mới - Trong nhà CQC nhiều tầng)
# ==============================================================================
def build_subway(MapBuilder):
    theme = {
        "kind": "subway",
        "ambient": ["sparks"],
        "ground": {"kind": "tile", "c": "#2f343a"},
        "fog": "#1e242c",
        "fogNear": 28,
        "fogFar": 115,
        "sky": {"top": "#10141a", "mid": "#1b222c", "horizon": "#2a333f"},
        "wet": 0.55,
        "sunDir": [-0.25, 0.9, -0.25],
        "sunColor": "#d8e6f5",
        "sunI": 2.3,
        "hemi": ["#9eb4c8", "#343a42"],
    }
    m = MapBuilder(
        'subway',
        'Nhà ga tàu điện ngầm',
        74,
        'Trong nhà · Cận chiến & Sân ga',
        'Nhà ga tàu điện ngầm kín mái: hai đường ray giữa sân ga, đoàn tàu metro đỗ có cửa đi xuyên qua, phòng điều khiển tầng 2 với cầu thang sắt và hành lang kỹ thuật hai bên.',
        theme,
        wall_m='concrete',
        wall_c='#434a54',
        wall_h=6.5,
        indoor=True,
    )

    # Bo góc tạo kiến trúc nhà ga chữ H bất đối xứng
    m.box([-33.0, 3.25, -31.0], [8.0, 6.5, 12.0], 'concrete', '#383e47')
    m.box([33.0, 3.25, 31.0], [8.0, 6.5, 12.0], 'concrete', '#383e47')

    # Sân ga nâng Tây (x=-23..-9, y=0.8m) & sân ga Đông (x=9..23, y=0.8m) với bậc thang lên ở 2 đầu Bắc/Nam
    m.box([-16.0, 0.4, 0.0], [14.0, 0.8, 34.0], 'tile', '#6d747c')
    m.box([16.0, 0.4, 0.0], [14.0, 0.8, 34.0], 'tile', '#6d747c')
    for fx in (-16.0, 16.0):
        m.stairs(fx, 19.0, -1, 2, 10.0, 0.4, 1.0, 'tile', '#858d96', 'z')
        m.stairs(fx, -19.0, 1, 2, 10.0, 0.4, 1.0, 'tile', '#858d96', 'z')
    # Vạch vàng an toàn mép sân ga
    m.dec('plane', [-9.35, 0.82, 0.0], [0.55, 33.6], '#e2b21a', 'plaster')
    m.dec('plane', [9.35, 0.82, 0.0], [0.55, 33.6], '#e2b21a', 'plaster')

    # Đường ray dưới lòng ga (giữa x=-9..+9)
    for tx in (-5.2, -2.6, 2.6, 5.2):
        m.dec('box', [tx, 0.06, 0.0], [0.16, 0.12, 68.0], '#7a8088', 'metal')
    for tz in range(-32, 34, 2):
        m.dec('box', [-3.9, 0.02, tz], [3.6, 0.04, 0.32], '#524030', 'wood')
        m.dec('box', [3.9, 0.02, tz], [3.6, 0.04, 0.32], '#524030', 'wood')

    # Hai đoàn tàu metro đỗ đối xứng lệch pha trên ray Tây (x=-4.2) & ray Đông (x=4.2)
    # Có vách hông chừa 2 cửa thông 3.2m để chạy xuyên toa & chắn hoàn toàn LOS spawn-to-spawn!
    def metro_car(cx, cz, col, accent):
        # Đầu & đuôi toa (chắn nhìn xuyên dọc đường ray)
        m.box([cx, 1.55, cz - 9.0], [3.1, 3.1, 1.2], 'metal', col)
        m.box([cx, 1.55, cz + 9.0], [3.1, 3.1, 1.2], 'metal', col)
        # Nóc toa
        m.box([cx, 3.25, cz], [3.2, 0.35, 19.2], 'metal', '#545c66')
        # Các đốt thành toa trái/phải chừa cửa ở cz - 3.5 và cz + 3.5
        for zoff, ln in [(-6.8, 3.2), (0.0, 3.6), (6.8, 3.2)]:
            m.box([cx - 1.45, 1.55, cz + zoff], [0.25, 2.8, ln], 'metal', col)
            m.box([cx + 1.45, 1.55, cz + zoff], [0.25, 2.8, ln], 'metal', col)
        # Dải sơn nhận diện tuyến tàu
        m.dec('box', [cx - 1.59, 1.1, cz], [0.04, 0.3, 18.0], accent, 'plaster')
        m.dec('box', [cx + 1.59, 1.1, cz], [0.04, 0.3, 18.0], accent, 'plaster')

    metro_car(-4.2, -5.0, '#2e5582', '#e5a922')
    metro_car(4.2, 5.0, '#8a3a2b', '#e2e6ea')

    # Bậc thang bước từ lòng ray lên sân ga hai bên tại giữa ga (cho phép cắt ngang linh hoạt)
    m.stairs(-8.5, 0.0, -1, 2, 4.0, 0.4, 0.7, 'tile', '#757d86', 'x')
    m.stairs(8.5, 0.0, 1, 2, 4.0, 0.4, 0.7, 'tile', '#757d86', 'x')

    # Hàng trụ thép sảnh ga (dày đặc hơn gần khu vực ray để tạo nhịp cột hầm ngầm)
    for pz in (-14.0, -5.0, 5.0, 14.0):
        m.box([-11.5, 3.6, pz], [1.1, 5.6, 1.1], 'pillar', '#59636e')
        m.box([11.5, 3.6, pz], [1.1, 5.6, 1.1], 'pillar', '#59636e')

    # Hành lang kỹ thuật Tây (x = -33..-24) & Đông (x = 24..33) với vách tường bê tông có cửa
    m.box([-23.5, 3.25, -14.0], [1.0, 6.5, 12.0], 'concrete', '#49525c')
    m.box([-23.5, 3.25, 10.0], [1.0, 6.5, 14.0], 'concrete', '#49525c')
    m.box([23.5, 3.25, -10.0], [1.0, 6.5, 14.0], 'concrete', '#49525c')
    m.box([23.5, 3.25, 14.0], [1.0, 6.5, 12.0], 'concrete', '#49525c')

    # Phòng điều khiển tầng lửng (y = 3.2m) bắc qua phần Bắc của ga (z = -24, x = -22..22)
    # Gầm cao 2.9m cho tàu và người chạy dưới!
    m.box([0.0, 3.05, -24.0], [42.0, 0.3, 4.2], 'metal', '#4e5862')
    m.box([0.0, 3.65, -22.0], [16.0, 0.85, 0.3], 'metal', '#c79b26')  # lan can ngắm xuống đường ray
    m.stairs(-26.5, -16.0, -1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')
    m.stairs(26.5, -16.0, -1, 8, 3.2, 0.4, 1.0, 'metal', '#646e78', 'z')

    # Quầy soát vé & cổng barie ở 2 đầu sảnh Spawn (tạo nấp tầm thấp + chặn ray trực diện)
    for x in (-12.0, -4.0, 4.0, 12.0):
        m.box([x, 0.7, 25.0], [2.4, 1.4, 1.6], 'metal', '#5d6770')
        m.box([x, 0.7, -28.0], [2.4, 1.4, 1.6], 'metal', '#5d6770')
    # Phòng trực vé trung tâm ở lối vào Nam & Bắc (height 2.8m chắn LOS tuyệt đối) + Kiosk thông tin sân ga
    m.box([0.0, 1.4, 21.5], [12.0, 2.8, 3.2], 'concrete', '#55606b')
    m.box([0.0, 1.4, -20.0], [12.0, 2.8, 3.2], 'concrete', '#55606b')
    m.box([-15.5, 1.9, 13.5], [6.4, 2.2, 2.0], 'metal', '#4e5862')
    m.box([15.5, 1.9, -13.5], [6.4, 2.2, 2.0], 'metal', '#4e5862')
    m.box([-9.2, 1.5, 19.5], [2.4, 3.0, 2.2], 'concrete', '#55606b')
    m.box([9.2, 1.5, -19.5], [2.4, 3.0, 2.2], 'concrete', '#55606b')

    # Thùng thiết bị, tủ điện & cột báo chỉ dẫn quanh Site A và Site B
    for p, s, mat, col in [
        ([-17.5, 1.5, -10.0], [2.2, 1.4, 2.2], 'crate', '#8a6b3e'),
        ([-19.5, 1.4, 4.0], [1.4, 1.2, 1.4], 'barrel', '#2f6a4f'),
        ([17.5, 1.5, 10.0], [2.2, 1.4, 2.2], 'crate', '#8a6b3e'),
        ([19.5, 1.4, -4.0], [1.4, 1.2, 1.4], 'barrel', '#a83c2b'),
        ([-29.0, 0.75, 0.0], [2.4, 1.5, 2.0], 'crate', '#7a6440'),
        ([29.0, 0.75, 0.0], [2.4, 1.5, 2.0], 'crate', '#7a6440'),
    ]:
        m.box(p, s, mat, col)

    # Dầm trần hầm & dải đèn huỳnh quang (decor, không va chạm)
    for dz in range(-28, 32, 10):
        m.dec('box', [0.0, 6.75, dz], [72.0, 0.5, 0.9], '#2c323a', 'concrete')
        for lx in (-16.0, 0.0, 16.0):
            m.dec('box', [lx, 6.42, dz], [3.6, 0.14, 0.55], '#d8ecff', 'plaster')

    m.set_spawns(
        [[-14, 32], [-9, 32], [-4, 32], [4, 32], [10, 32]],
        [[-10, -32], [-4, -32], [4, -32], [9, -32], [14, -32]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "indoor-subway-station-cqc",
        "tacticalProfile": "split-platforms-through-train-and-mezzanine",
        "footprint": {
            "shape": "stepped-metro-concourse",
            "width": 74,
            "depth": 74,
            "areaRatio": 0.80,
            "polygon": [[-29, -37], [37, -37], [37, 25], [29, 25], [29, 37], [-37, 37], [-37, -25], [-29, -25]],
            "carvedZones": ["NW Ticket Cutout", "SE Substation Cutout"],
        },
        "bombSites": [
            {"id": "A", "name": "Sân ga Tuyến 1 Tây", "x": -16.0, "y": 0.8, "z": -6.0, "radius": 4.6},
            {"id": "B", "name": "Sân ga Tuyến 2 Đông", "x": 16.0, "y": 0.8, "z": 6.0, "radius": 4.6},
        ],
        "routes": [
            {"id": "west_service_hall", "name": "Hành lang kỹ thuật Tây", "laneType": "flank", "lengthM": 58, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-14, 0, 32], [-29, 0, 18], [-29, 0, -2], [-16, 0.8, -6]]},
            {"id": "mid_train_crossing", "name": "Đường ray & Toa tàu trung tâm", "laneType": "mid", "lengthM": 64, "minWidthM": 3.0, "maxElevationM": 0.8,
             "waypoints": [[-4, 0, 32], [-4.2, 0, 10], [0, 0, 0], [4.2, 0, -10], [4, 0, -32]]},
            {"id": "east_service_hall", "name": "Hành lang kỹ thuật Đông", "laneType": "flank", "lengthM": 58, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[10, 0, -32], [29, 0, -18], [29, 0, 2], [16, 0.8, 6]]},
            {"id": "control_mezzanine", "name": "Cầu bộ hành & Phòng điều khiển", "laneType": "vertical", "lengthM": 54, "minWidthM": 3.2, "maxElevationM": 3.2,
             "waypoints": [[-26.5, 0, -16], [-26.5, 3.2, -24], [0, 3.2, -24], [26.5, 3.2, -24], [26.5, 0, -16]]},
        ],
        "elevationZones": [
            {"id": "platform_west", "elevationM": 0.8, "desc": "Sân ga Tây"},
            {"id": "platform_east", "elevationM": 0.8, "desc": "Sân ga Đông"},
            {"id": "control_skybridge", "elevationM": 3.2, "desc": "Cầu điều khiển tầng 2 nhìn bao quát đường ray"},
        ],
        "ambushSpots": [[-4.2, 0, -5], [4.2, 0, 5], [0, 3.2, -24], [-24, 0, -2]],
        "chokePoints": [[-4.2, -1.5], [4.2, 1.5], [-23.5, -2], [23.5, 2]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Ticket Booths + Parked Metro Trains"},
        ],
        "landmarks": ["Parked Metro Cars", "Yellow Platform Edge", "Steel Control Skybridge", "Fluorescent Ceiling Vault"],
    })
    return m


# ==============================================================================
# 6. CARGOSHIP - TÀU HÀNG QUÂN SỰ (Map mới - Boong tàu nhiều tầng giữa biển)
# ==============================================================================
def build_cargoship(MapBuilder):
    theme = {
        "kind": "cargoship",
        "ambient": ["mist"],
        "ground": {"kind": "metal", "c": "#46525e"},
        "fog": "#b7ccd9",
        "fogNear": 60,
        "fogFar": 250,
        "sky": {"top": "#2b6aa8", "mid": "#6ea8d1", "horizon": "#d6e6f0"},
        "wet": 0.65,
        "sunDir": [-0.38, 0.78, -0.35],
        "sunColor": "#fff1d4",
        "sunI": 3.3,
        "hemi": ["#c8dced", "#5c646c"],
    }
    m = MapBuilder(
        'cargoship',
        'Tàu hàng quân sự',
        84,
        'Biển · Boong tàu nhiều tầng',
        'Chiến đấu trên tàu hàng quân sự giữa biển khơi: hành lang mạn tàu hai bên, mê cung container giữa boong, khoang máy tầng hầm và đài chỉ huy 2 tầng phía lái.',
        theme,
        wall_m='metal',
        wall_c='#334454',
        wall_h=4.5,
        indoor=False,
    )

    # Biển xanh bao quanh hai mạn tàu (x < -21 và x > +21) + vách mũi/lái bo mạch tạo dáng tàu thuôn
    m.box([-32.0, 0.9, 0.0], [20.0, 1.8, 84.0], 'water', '#205d80')
    m.box([32.0, 0.9, 0.0], [20.0, 1.8, 84.0], 'water', '#205d80')
    m.dec('plane', [-32.0, 1.82, 0.0], [20.0, 84.0], '#27729c', 'water', tile=4)
    m.dec('plane', [32.0, 1.82, 0.0], [20.0, 84.0], '#27729c', 'water', tile=4)
    # Vát góc mũi tàu phía Bắc
    m.box([-19.0, 2.2, -37.0], [6.0, 4.4, 10.0], 'metal', '#293745')
    m.box([19.0, 2.2, -37.0], [6.0, 4.4, 10.0], 'metal', '#293745')

    # Thành mạn tàu thép cao chắn rơi xuống biển (x = ±21.5)
    m.box([-21.4, 1.4, 0.0], [1.2, 2.8, 84.0], 'metal', '#993a2a')
    m.box([21.4, 1.4, 0.0], [1.2, 2.8, 84.0], 'metal', '#993a2a')

    # Sàn boong tầng 2 mạn Tây & mạn Đông (y = 2.8m, 7 bậc x 0.4m = 2.8m)
    m.box([-17.5, 2.65, 2.0], [5.4, 0.3, 28.0], 'metal', '#54616e')
    m.box([17.5, 2.65, -2.0], [5.4, 0.3, 28.0], 'metal', '#54616e')
    m.box([-14.9, 3.25, 2.0], [0.25, 0.9, 14.0], 'metal', '#c79b26')
    m.box([14.9, 3.25, -2.0], [0.25, 0.9, 14.0], 'metal', '#c79b26')
    m.stairs(-17.5, 23.0, -1, 7, 3.4, 0.4, 1.0, 'metal', '#647280', 'z')
    m.stairs(-17.5, -19.0, 1, 7, 3.4, 0.4, 1.0, 'metal', '#647280', 'z')
    m.stairs(17.5, 19.0, -1, 7, 3.4, 0.4, 1.0, 'metal', '#647280', 'z')
    m.stairs(17.5, -23.0, 1, 7, 3.4, 0.4, 1.0, 'metal', '#647280', 'z')

    # Cấu trúc Đài chỉ huy (Bridge Superstructure) ở phía Nam/Trung tâm (z = 18..28) có hành lang xuyên
    # & cầu thang leo lên Boong chỉ huy y = 3.2m
    m.box([-10.5, 2.1, 21.0], [5.5, 4.2, 6.0], 'plaster', '#dce2e6')  # Khối cabin trái
    m.box([10.5, 2.1, 21.0], [5.5, 4.2, 6.0], 'plaster', '#dce2e6')   # Khối cabin phải
    m.box([0.0, 3.05, 21.0], [16.0, 0.3, 6.0], 'metal', '#5f6c78')     # Sàn cầu nối tầng 2 (gầm đi xuyên trục Z!)
    m.box([0.0, 3.65, 18.1], [10.0, 0.85, 0.25], 'metal', '#c79b26')   # Lan can nhìn ra khoang hàng
    m.stairs(0.0, 29.0, -1, 8, 3.6, 0.4, 1.0, 'metal', '#687684', 'z')
    # Tháp radar trên nóc cabin chỉ huy (decor)
    m.dec('box', [0.0, 5.6, 23.0], [8.0, 2.2, 3.4], '#e4e8ec', 'plaster')
    m.dec('cyl', [0.0, 8.2, 23.0], [0.22, 0.35, 3.2, 10], '#b83c2a', 'metal')

    # Khoang hàng Container zic-zac giữa boong (tạo mê cung tầm gần & chặn 100% LOS giữa 2 đầu tàu)
    containers = [
        (0.0, 1.35, 7.5, [6.4, 2.7, 2.6], '#b8462c'),
        (-7.5, 1.35, 1.5, [2.6, 2.7, 6.2], '#2b6b7a'),
        (7.5, 1.35, -1.5, [2.6, 2.7, 6.2], '#c48d2b'),
        (0.0, 1.35, -7.5, [6.4, 2.7, 2.6], '#345275'),
        (-6.0, 1.35, -15.5, [5.8, 2.7, 2.6], '#2e6656'),
        (6.0, 1.35, 14.0, [5.8, 2.7, 2.6], '#8f462d'),
        (-5.5, 1.35, 28.0, [4.8, 2.7, 2.4], '#345275'),
        (5.5, 1.35, -27.5, [4.8, 2.7, 2.4], '#b8462c'),
        # Tầng container xếp chồng tạo chiều cao ấn tượng
        (-7.5, 4.05, 1.5, [2.5, 2.7, 6.0], '#96422b'),
        (7.5, 4.05, -1.5, [2.5, 2.7, 6.0], '#2c5a6e'),
    ]
    for cx, cy, cz, sz, col in containers:
        m.box([cx, cy, cz], sz, 'container', col)

    # Cần cẩu boong giữa tàu (4 chân tháp đi qua bên dưới)
    for lx in (-2.4, 2.4):
        for lz in (-1.2, 1.2):
            m.box([lx, 2.2, lz], [0.85, 4.4, 0.85], 'metal', '#c79b26')
    m.dec('box', [0.0, 5.2, 0.0], [6.4, 1.2, 3.8], '#d1a428', 'metal')
    m.dec('box', [0.0, 8.6, -7.5], [1.2, 1.2, 18.0], '#d1a428', 'metal', r=[-0.38, 0, 0])

    # Thùng gỗ & thùng dầu quanh Site A (Mũi tàu) và Site B (Khoang lái)
    for p, mat, col in [
        ([-10.5, 0.65, -22.5], 'crate', '#9b7b4c'),
        ([-13.0, 0.6, -18.0], 'barrel', '#a83c2b'),
        ([11.5, 0.65, 11.0], 'crate', '#8a6b3e'),
        ([13.5, 0.6, 15.0], 'barrel', '#2f6a4f'),
        ([0.0, 0.65, -31.5], 'barrier', '#7a8086'),
        ([0.0, 0.65, 32.5], 'barrier', '#7a8086'),
    ]:
        m.box(p, [1.5, 1.3, 1.5], mat, col)

    m.dec('plane', [-10.0, 0.02, -21.0], [6.0, 6.0], '#68727c', 'tile')
    m.dec('plane', [10.0, 0.02, 11.0], [6.0, 6.0], '#68727c', 'tile')
    # Chi tiết boong tàu: ống khói tàu, cột ăng-ten, xuồng cứu sinh, đèn boong & vạch đánh dấu boong lái
    m.dec('cyl', [-6.0, 6.2, 23.0], [0.85, 1.0, 3.8, 12], '#2d3742', 'metal')
    m.dec('cyl', [6.0, 6.2, 23.0], [0.85, 1.0, 3.8, 12], '#2d3742', 'metal')
    m.dec('box', [-20.2, 3.2, -8.0], [1.4, 1.0, 4.6], '#d9532b', 'plaster')
    m.dec('box', [20.2, 3.2, 8.0], [1.4, 1.0, 4.6], '#d9532b', 'plaster')
    m.dec('box', [0.0, 0.03, -34.0], [28.0, 0.04, 0.45], '#e2b21a', 'plaster')
    m.dec('box', [0.0, 0.03, 34.0], [28.0, 0.04, 0.45], '#e2b21a', 'plaster')
    m.dec('cone', [0.0, 10.6, 23.0], [0.9, 1.8], '#c4ccd4', 'metal', seg=8)
    m.dec('sphere', [-10.0, 4.5, 21.0], [0.55], '#f5e09b', 'plaster')
    m.dec('sphere', [10.0, 4.5, 21.0], [0.55], '#f5e09b', 'plaster')

    m.set_spawns(
        [[-10, 36], [-5, 36], [0, 36], [5, 36], [10, 36]],
        [[-10, -36], [-5, -36], [0, -36], [5, -36], [10, -36]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "multi-deck-military-cargoship",
        "tacticalProfile": "tight-container-corridors-and-superstructure-bridge",
        "footprint": {
            "shape": "naval-cargo-vessel",
            "width": 84,
            "depth": 84,
            "areaRatio": 0.56,
            "polygon": [[-16, -42], [16, -42], [22, -32], [22, 42], [-22, 42], [-22, -32]],
            "carvedZones": ["Port & Starboard Open Sea", "Tapered Bow Hull"],
        },
        "bombSites": [
            {"id": "A", "name": "Khoang Container Mũi tàu", "x": -9.5, "y": 0.0, "z": -20.5, "radius": 4.5},
            {"id": "B", "name": "Khoang Máy & Boong Lái", "x": 10.0, "y": 0.0, "z": 11.5, "radius": 4.5},
        ],
        "routes": [
            {"id": "port_catwalk", "name": "Hành lang mạn trái tầng 2", "laneType": "vertical", "lengthM": 54, "minWidthM": 3.4, "maxElevationM": 2.8,
             "waypoints": [[-17.5, 0, 23], [-17.5, 2.8, 2], [-17.5, 0, -19]]},
            {"id": "mid_container_hold", "name": "Mê cung Container giữa boong", "laneType": "mid", "lengthM": 68, "minWidthM": 3.6, "maxElevationM": 0.0,
             "waypoints": [[0, 0, 36], [-3.5, 0, 12], [0, 0, 0], [3.5, 0, -12], [0, 0, -36]]},
            {"id": "starboard_catwalk", "name": "Hành lang mạn phải tầng 2", "laneType": "vertical", "lengthM": 54, "minWidthM": 3.4, "maxElevationM": 2.8,
             "waypoints": [[17.5, 0, -23], [17.5, 2.8, -2], [17.5, 0, 19]]},
            {"id": "command_bridge", "name": "Đài chỉ huy tầng 2", "laneType": "flank", "lengthM": 42, "minWidthM": 3.6, "maxElevationM": 3.2,
             "waypoints": [[0, 0, 29], [0, 3.2, 21], [0, 0, 12]]},
        ],
        "elevationZones": [
            {"id": "port_upper_deck", "elevationM": 2.8, "desc": "Boong tầng 2 mạn trái"},
            {"id": "starboard_upper_deck", "elevationM": 2.8, "desc": "Boong tầng 2 mạn phải"},
            {"id": "command_deck", "elevationM": 3.2, "desc": "Đài chỉ huy phía lái"},
        ],
        "ambushSpots": [[-17.5, 2.8, 0], [17.5, 2.8, 0], [0, 3.2, 21], [0, 0, 0]],
        "chokePoints": [[-10.5, 21], [10.5, 21], [-4, 7.5], [4, -7.5]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Staggered Cargo Containers + Central Crane Base"},
        ],
        "landmarks": ["Yellow Deck Crane", "3-Tier Command Bridge", "Stacked Shipping Containers", "Open Ocean Sides"],
    })
    return m


# ==============================================================================
# 7. SAIGON - ĐÔ THỊ HIỆN ĐẠI (Nâng cấp toàn diện - Map A 3 tuyến)
# ==============================================================================
def build_saigon(MapBuilder):
    theme = {
        "kind": "city",
        "ambient": ["mist"],
        "ground": {"kind": "tile", "c": "#868b90"},
        "fog": "#c4d0d6",
        "fogNear": 65,
        "fogFar": 250,
        "sky": {"top": "#3e78b0", "mid": "#8ab8d4", "horizon": "#d8e4e8"},
        "wet": 0.4,
        "sunDir": [-0.4, 0.8, -0.35],
        "sunColor": "#fff1d8",
        "sunI": 3.25,
        "hemi": ["#c9d8e2", "#6a6e70"],
    }
    m = MapBuilder(
        'saigon',
        'Đô thị hiện đại – TP.HCM',
        76,
        'Đô thị · Đại lộ & Công trường',
        'Quảng trường đô thị hiện đại 3 tuyến: sảnh văn phòng kính phía Tây có lối đi xuyên bên trong, giàn giáo công trường 2 tầng phía Đông, đại lộ xe cộ và tượng đài trung tâm.',
        theme,
        wall_m='concrete',
        wall_c='#9aa0a6',
        wall_h=6.5,
        indoor=False,
    )

    # Bo góc phố
    m.box([-34.0, 3.25, -34.0], [8.0, 6.5, 8.0], 'plaster', '#788088')
    m.box([34.0, 3.25, 34.0], [8.0, 6.5, 8.0], 'plaster', '#788088')

    # Khối sảnh Văn phòng hiện đại phía Tây (x = -26..-13, z = -10..10) đi xuyên vào trong qua 3 cửa rộng 3.4m
    m.box([-26.5, 2.5, 0.0], [1.0, 5.0, 20.0], 'plaster', '#cfd6dc')
    m.box([-13.5, 2.5, -6.5], [1.0, 5.0, 7.0], 'plaster', '#cfd6dc')
    m.box([-13.5, 2.5, 6.5], [1.0, 5.0, 7.0], 'plaster', '#cfd6dc')  # cửa giữa ra đại lộ rộng 6m
    m.box([-22.5, 2.5, -10.0], [7.0, 5.0, 1.0], 'plaster', '#cfd6dc') # cửa Bắc rộng 4.5m
    m.box([-22.5, 2.5, 10.0], [7.0, 5.0, 1.0], 'plaster', '#cfd6dc')  # cửa Nam rộng 4.5m
    m.box([-20.0, 5.2, 0.0], [14.0, 0.4, 21.0], 'metal', '#435566')   # Mái văn phòng
    m.box([-20.0, 0.7, -3.5], [3.6, 1.4, 1.4], 'wood', '#7a583b')    # Quầy lễ tân
    m.box([-20.0, 0.7, 3.5], [3.6, 1.4, 1.4], 'wood', '#7a583b')

    # Công trường xây dựng 2 tầng phía Đông (y = 2.8m) với cầu thang lên từ Bắc & Nam
    m.box([21.0, 2.65, 0.0], [6.5, 0.3, 18.0], 'metal', '#646e78')
    m.box([17.9, 3.25, 0.0], [0.3, 0.9, 10.0], 'metal', '#d49a22')
    m.stairs(21.0, 16.0, -1, 7, 3.4, 0.4, 1.0, 'metal', '#707b86', 'z')
    m.stairs(21.0, -16.0, 1, 7, 3.4, 0.4, 1.0, 'metal', '#707b86', 'z')
    # Cần cẩu công trường trang trí
    m.box([29.0, 5.0, -12.0], [1.8, 10.0, 1.8], 'metal', '#d49a22')
    m.dec('box', [20.0, 10.6, -12.0], [22.0, 1.1, 1.4], '#d49a22', 'metal')

    # Khối Tượng đài & Trụ bảng quảng cáo Trung tâm (chặn tuyệt đối spawn-to-spawn LOS dọc đại lộ)
    m.box([0.0, 1.4, 0.0], [8.5, 2.8, 5.0], 'stone', '#8f9499')
    m.dec('box', [0.0, 5.2, 0.0], [4.6, 4.8, 2.2], '#2d5c88', 'metal')
    m.box([-7.5, 1.35, 13.5], [4.6, 2.7, 2.4], 'container', '#2d5a6b')   # Xe tải/container Nam
    m.box([7.5, 1.35, -13.5], [4.6, 2.7, 2.4], 'container', '#9e472e')   # Xe tải/container Bắc
    m.box([12.2, 1.4, 13.5], [6.4, 2.8, 2.4], 'plaster', '#b5bcc2')     # Ki-ốt kính đại lộ Đông
    m.box([-11.2, 1.4, -14.5], [5.4, 2.8, 2.4], 'plaster', '#b5bcc2')   # Ki-ốt kính đại lộ Tây
    m.box([0.0, 1.25, 20.5], [7.2, 2.5, 2.2], 'barrier', '#788088')      # Trạm xe buýt chắn trước A
    m.box([0.0, 1.25, -20.5], [7.2, 2.5, 2.2], 'barrier', '#788088')     # Trạm xe buýt chắn trước B

    # Ô tô đậu & rào chắn quanh Site A & Site B
    for p, s, mat, col in [
        ([-19.0, 0.65, -18.5], [2.8, 1.3, 1.8], 'crate', '#8a6b3e'),
        ([-14.5, 0.65, -21.0], [2.4, 1.3, 1.6], 'container', '#3c6278'),
        ([14.5, 0.65, 19.5], [2.6, 1.3, 1.8], 'container', '#b55635'),
        ([23.0, 0.65, 17.5], [2.2, 1.3, 1.8], 'crate', '#8a6b3e'),
        ([-6.0, 0.6, -10.5], [2.4, 1.2, 1.4], 'barrier', '#9ca2a6'),
        ([6.0, 0.6, 10.5], [2.4, 1.2, 1.4], 'barrier', '#9ca2a6'),
    ]:
        m.box(p, s, mat, col)

    # Cây xanh vỉa hè & vạch kẻ đại lộ
    for tx, tz in [(-11, 22), (11, -22), (-29, -24), (29, 24), (-29, 18), (29, -18)]:
        m.tree(tx, tz, 3.6, '#4b7a38', 1.6)
    for zz in range(-30, 34, 6):
        m.dec('plane', [0.0, 0.02, zz], [0.35, 2.8], '#e8e4d8', 'plaster')
    m.dec('plane', [-17.5, 0.02, -16.5], [5.8, 5.8], '#6b7278', 'tile')
    m.dec('plane', [19.0, 0.02, 16.5], [5.8, 5.8], '#6b7278', 'tile')

    m.set_spawns(
        [[-14, 31], [-7, 31], [0, 31], [7, 31], [14, 31]],
        [[-14, -31], [-7, -31], [0, -31], [7, -31], [14, -31]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "modern-city-3lane-avenue",
        "tacticalProfile": "office-lobby-avenue-and-construction-scaffold",
        "footprint": {
            "shape": "city-block-plaza",
            "width": 76,
            "depth": 76,
            "areaRatio": 0.78,
            "polygon": [[-30, -38], [38, -38], [38, 30], [30, 30], [30, 38], [-38, 38], [-38, -30], [-30, -30]],
            "carvedZones": ["NW Corner Highrise", "SE Corner Highrise"],
        },
        "bombSites": [
            {"id": "A", "name": "Bãi đỗ xe Văn phòng Bắc", "x": -17.5, "y": 0.0, "z": -15.5, "radius": 4.5},
            {"id": "B", "name": "Công trường Xây dựng Đông-Nam", "x": 19.0, "y": 0.0, "z": 16.5, "radius": 4.5},
        ],
        "routes": [
            {"id": "west_office_lobby", "name": "Sảnh Văn phòng Tây", "laneType": "main", "lengthM": 52, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-14, 0, 31], [-19, 0, 14], [-17, 0, 0], [-17.5, 0, -15.5]]},
            {"id": "central_avenue", "name": "Đại lộ Trung tâm", "laneType": "mid", "lengthM": 64, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[0, 0, 31], [4.5, 0, 14], [-4.5, 0, 0], [4.5, 0, -14], [0, 0, -31]]},
            {"id": "east_scaffold", "name": "Giàn giáo Công trường tầng 2", "laneType": "vertical", "lengthM": 48, "minWidthM": 3.4, "maxElevationM": 2.8,
             "waypoints": [[21, 0, 16], [21, 2.8, 0], [21, 0, -16]]},
        ],
        "elevationZones": [
            {"id": "scaffold_deck", "elevationM": 2.8, "desc": "Sàn công trường tầng 2 cánh Đông"},
        ],
        "ambushSpots": [[21, 2.8, 0], [-19, 0, 0], [0, 0, 12], [-12, 0, -16]],
        "chokePoints": [[-13.5, 0], [-19.5, 10], [-19.5, -10], [21, 9]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Bus Shelters + Central Monument + Containers"},
        ],
        "landmarks": ["Glass Office Lobby", "Construction Crane & Scaffold", "Central Boulevard Monument", "Sidewalk Trees"],
    })
    return m


# ==============================================================================
# 8. SAPA - LÀNG NÚI SA PA (Nâng cấp toàn diện - Ruộng bậc thang & Cầu treo)
# ==============================================================================
def build_sapa(MapBuilder):
    theme = {
        "kind": "mountain",
        "ambient": ["mist"],
        "ground": {"kind": "grass", "c": "#6b8447"},
        "fog": "#c4cfd1",
        "fogNear": 55,
        "fogFar": 220,
        "sky": {"top": "#4c7ba8", "mid": "#9ebcc9", "horizon": "#dce4e4"},
        "wet": 0.5,
        "sunDir": [-0.35, 0.76, -0.4],
        "sunColor": "#fff0d8",
        "sunI": 3.05,
        "hemi": ["#c9d7e0", "#5f6e45"],
    }
    m = MapBuilder(
        'sapa',
        'Làng núi Sa Pa – Lào Cai',
        76,
        'Núi cao · Bậc thang & Cầu treo',
        'Bản làng vùng cao nhiều tầng địa hình: tháp chuông đá quan sát, cầu gỗ treo nối hai sườn đồi ở độ cao 2.8m, ruộng bậc thang leo lên được và dãy nhà gỗ dân tộc.',
        theme,
        wall_m='stone',
        wall_c='#656d60',
        wall_h=6.0,
        indoor=False,
    )

    # Vách núi đá cao cắt góc địa hình tự nhiên
    m.box([-33.0, 3.0, -32.0], [10.0, 6.0, 12.0], 'stone', '#555d52')
    m.box([33.0, 3.0, 32.0], [10.0, 6.0, 12.0], 'stone', '#555d52')

    # Ruộng bậc thang Trung tâm leo được (đỉnh rộng y=1.6m) + Tháp chuông đá chắn giữa
    m.box([0.0, 0.8, 0.0], [10.0, 1.6, 8.0], 'stone', '#787e6d')
    m.stairs(0.0, 8.0, -1, 4, 6.0, 0.4, 1.0, 'stone', '#858b78', 'z')
    m.stairs(0.0, -8.0, 1, 4, 6.0, 0.4, 1.0, 'stone', '#858b78', 'z')
    # Tháp chuông đá trên gò (cao chắn LOS từ mặt đất và cao hơn mắt người!)
    m.box([0.0, 3.2, 0.0], [3.6, 3.2, 3.6], 'stone', '#6c7268')
    m.dec('prism', [0.0, 5.6, 0.0], [4.4, 1.6, 4.4], '#543b27', 'wood')

    # Hai sườn đồi gỗ 2 bên (x=-19 & x=+19, y=2.8m) nối nhau bằng cầu treo bắc ngang phía Bắc (z=-10)
    m.box([-21.0, 1.4, -2.0], [8.0, 2.8, 12.0], 'wood', '#735032')
    m.box([21.0, 1.4, 2.0], [8.0, 2.8, 12.0], 'wood', '#735032')
    m.stairs(-21.0, 11.0, -1, 7, 3.6, 0.4, 1.0, 'stone', '#858b78', 'z')
    m.stairs(21.0, -11.0, 1, 7, 3.6, 0.4, 1.0, 'stone', '#858b78', 'z')
    # Cầu treo gỗ bắc ngang giữa sườn Tây và Đông ở z = -10.5 (y = 2.8m)
    m.box([0.0, 2.65, -10.5], [38.0, 0.3, 2.8], 'wood', '#855c38')
    m.box([-8.0, 3.2, -9.2], [8.0, 0.8, 0.25], 'wood', '#5c3d22')
    m.box([8.0, 3.2, -11.8], [8.0, 0.8, 0.25], 'wood', '#5c3d22')
    m.stairs(-21.0, -16.0, 1, 7, 3.0, 0.4, 1.0, 'wood', '#7d5634', 'z')
    m.stairs(21.0, 16.0, -1, 7, 3.0, 0.4, 1.0, 'wood', '#7d5634', 'z')

    # Nhà gỗ vùng cao & vách đá chặn mọi hướng bắn thẳng giữa hai spawn
    for px, pz, ps, mat, col in [
        (-11.0, 15.5, [6.2, 3.0, 3.4], 'wood', '#735032'),
        (11.0, -15.5, [6.2, 3.0, 3.4], 'wood', '#735032'),
        (-9.0, -17.0, [4.6, 2.8, 2.6], 'stone', '#6c7366'),
        (9.0, 17.0, [4.6, 2.8, 2.6], 'stone', '#6c7366'),
        (-28.0, 12.0, [4.8, 3.2, 5.5], 'wood', '#6e4b2e'),
        (28.0, -12.0, [4.8, 3.2, 5.5], 'wood', '#6e4b2e'),
        (-13.5, -11.5, [2.2, 1.3, 1.8], 'crate', '#8a6842'),
        (13.5, 11.5, [2.2, 1.3, 1.8], 'crate', '#8a6842'),
    ]:
        m.box([px, ps[1] * 0.5, pz], ps, mat, col)
        if ps[1] >= 3.0:
            m.dec('prism', [px, ps[1] + 0.75, pz], [ps[0] + 0.8, 1.5, ps[2] + 0.8], '#4e3522', 'wood')

    for tx, tz in [(-29, 25), (29, -25), (-8, 26), (8, -26), (-30, -14), (30, 14)]:
        m.tree(tx, tz, 3.6, '#3e6936', 1.7)
    m.dec('plane', [-14.0, 0.02, -16.0], [5.8, 5.8], '#8a8572', 'stone')
    m.dec('plane', [14.0, 0.02, 16.0], [5.8, 5.8], '#8a8572', 'stone')

    m.set_spawns(
        [[-14, 31], [-7, 31], [0, 31], [7, 31], [14, 31]],
        [[-14, -31], [-7, -31], [0, -31], [7, -31], [14, -31]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "tiered-mountain-village",
        "tacticalProfile": "hill-terraces-suspension-bridge-and-belltower",
        "footprint": {
            "shape": "stepped-mountain-ridge",
            "width": 76,
            "depth": 76,
            "areaRatio": 0.76,
            "polygon": [[-28, -38], [38, -38], [38, 26], [28, 26], [28, 38], [-38, 38], [-38, -26], [-28, -26]],
            "carvedZones": ["NW Cliff", "SE Cliff"],
        },
        "bombSites": [
            {"id": "A", "name": "Bãi đá Ruộng Bậc thang Bắc", "x": -14.5, "y": 0.0, "z": -16.5, "radius": 4.5},
            {"id": "B", "name": "Sân Nhà Gỗ Đông-Nam", "x": 14.5, "y": 0.0, "z": 16.5, "radius": 4.5},
        ],
        "routes": [
            {"id": "west_terrace", "name": "Sườn đồi Tây", "laneType": "vertical", "lengthM": 56, "minWidthM": 3.4, "maxElevationM": 2.8,
             "waypoints": [[-14, 0, 31], [-21, 0, 11], [-21, 2.8, -2], [-21, 0, -16], [-14.5, 0, -16.5]]},
            {"id": "mid_belltower", "name": "Đồi Tháp Chuông Trung tâm", "laneType": "mid", "lengthM": 64, "minWidthM": 3.6, "maxElevationM": 1.6,
             "waypoints": [[0, 0, 31], [0, 0, 14], [4.5, 0, 0], [0, 0, -14], [0, 0, -31]]},
            {"id": "suspension_bridge", "name": "Cầu treo gỗ tầng 2", "laneType": "vertical", "lengthM": 44, "minWidthM": 2.8, "maxElevationM": 2.8,
             "waypoints": [[-21, 2.8, -10.5], [0, 2.8, -10.5], [21, 2.8, -10.5]]},
            {"id": "east_village", "name": "Bản làng sườn Đông", "laneType": "flank", "lengthM": 56, "minWidthM": 3.4, "maxElevationM": 2.8,
             "waypoints": [[14, 0, -31], [21, 0, -11], [21, 2.8, 2], [21, 0, 16], [14.5, 0, 16.5]]},
        ],
        "elevationZones": [
            {"id": "central_terrace", "elevationM": 1.6, "desc": "Bậc thang đá trung tâm"},
            {"id": "suspension_skyway", "elevationM": 2.8, "desc": "Cầu treo gỗ nối hai sườn núi"},
        ],
        "ambushSpots": [[0, 2.8, -10.5], [-21, 2.8, -2], [21, 2.8, 2], [0, 1.6, 3]],
        "chokePoints": [[-11, 15.5], [11, -15.5], [0, -10.5], [4.5, 0]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Bell Tower + Wooden Houses + Boulders"},
        ],
        "landmarks": ["Stone Bell Tower", "Suspension Wooden Bridge", "Stepped Rice Terraces", "Mountain Pines"],
    })
    return m


# ==============================================================================
# 9. ANGKOR - ĐỀN CỔ TRONG RỪNG (Nâng cấp toàn diện - Map D Sân trung tâm)
# ==============================================================================
def build_angkor(MapBuilder):
    theme = {
        "kind": "mountain",
        "ambient": ["mist", "petals"],
        "ground": {"kind": "stone", "c": "#8a8574"},
        "fog": "#c7ccc0",
        "fogNear": 60,
        "fogFar": 235,
        "sky": {"top": "#4c7ba3", "mid": "#9ebcce", "horizon": "#dce2d8"},
        "wet": 0.45,
        "sunDir": [-0.38, 0.78, -0.36],
        "sunColor": "#ffefd4",
        "sunI": 3.15,
        "hemi": ["#cbd6de", "#696652"],
    }
    m = MapBuilder(
        'angkor',
        'Đền cổ Angkor Wat – Campuchia',
        76,
        'Đền cổ · Sân nghi lễ & Hành lang đá',
        'Quần thể đền cổ giữa rừng nhiệt đới: sân nghi lễ trung tâm rộng với đài tháp bậc thang 2.4m ở giữa, bao quanh bởi 4 hành lang đá rêu phong, tượng đá và rễ cây cổ thụ.',
        theme,
        wall_m='stone',
        wall_c='#747061',
        wall_h=6.5,
        indoor=False,
    )

    m.box([-33.5, 3.25, -33.5], [9.0, 6.5, 9.0], 'stone', '#666355')
    m.box([33.5, 3.25, 33.5], [9.0, 6.5, 9.0], 'stone', '#666355')

    # Sân nghi lễ Trung tâm với Tháp Đền cổ leo bậc lên y = 2.4m (chắn LOS giữa A và B!)
    m.box([0.0, 1.2, 0.0], [7.2, 2.4, 7.2], 'stone', '#767262')
    m.stairs(0.0, 7.6, -1, 6, 4.0, 0.4, 0.7, 'stone', '#85806f', 'z')
    m.stairs(0.0, -7.6, 1, 6, 4.0, 0.4, 0.7, 'stone', '#85806f', 'z')
    m.dec('cone', [0.0, 4.6, 0.0], [3.2, 4.4], '#636052', 'stone', seg=6)

    # 4 hành lang đá bao quanh sân nghi lễ (chừa cửa 3.8m rộng rãi khắp 4 hướng)
    m.box([-15.5, 1.7, -8.5], [2.4, 3.4, 11.0], 'stone', '#7d796a')
    m.box([-15.5, 1.7, 8.5], [2.4, 3.4, 11.0], 'stone', '#7d796a')
    m.box([15.5, 1.7, -8.5], [2.4, 3.4, 11.0], 'stone', '#7d796a')
    m.box([15.5, 1.7, 8.5], [2.4, 3.4, 11.0], 'stone', '#7d796a')
    # Tường bình phong Bắc & Nam chắn nhìn xuyên giữa Spawn A & B
    m.box([-8.5, 1.5, 18.0], [6.5, 3.0, 2.2], 'stone', '#767262')
    m.box([8.5, 1.5, 18.0], [6.5, 3.0, 2.2], 'stone', '#767262')
    m.box([-8.5, 1.5, -18.0], [6.5, 3.0, 2.2], 'stone', '#767262')
    m.box([8.5, 1.5, -18.0], [6.5, 3.0, 2.2], 'stone', '#767262')
    # Tượng đá canh cổng hành lang Tây & Đông (chặn hành lang thẳng x=±12)
    m.box([-12.0, 1.4, 0.0], [2.8, 2.8, 3.4], 'stone', '#726e5f')
    m.box([12.0, 1.4, 0.0], [2.8, 2.8, 3.4], 'stone', '#726e5f')
    m.dec('cone', [-12.0, 3.8, 0.0], [1.4, 2.0], '#656254', 'stone', seg=4)
    m.dec('cone', [12.0, 3.8, 0.0], [1.4, 2.0], '#656254', 'stone', seg=4)
    # Đỉnh tháp cổng trang trí trên bình phong
    for bx, bz in [(-8.5, 18.0), (8.5, 18.0), (-8.5, -18.0), (8.5, -18.0)]:
        m.dec('cone', [bx, 4.2, bz], [1.8, 2.4], '#656254', 'stone', seg=4)

    # Điểm nấp tượng đá & rương cổ vật quanh Site A & Site B
    for p, s, mat, col in [
        ([-24.0, 0.7, -14.0], [2.2, 1.4, 2.2], 'crate', '#856542'),
        ([-21.5, 1.1, -6.5], [2.4, 2.2, 2.4], 'stone', '#787464'),
        ([24.0, 0.7, 14.0], [2.2, 1.4, 2.2], 'crate', '#856542'),
        ([21.5, 1.1, 6.5], [2.4, 2.2, 2.4], 'stone', '#787464'),
        ([0.0, 0.65, 12.0], [3.2, 1.3, 1.4], 'barrier', '#807c6d'),
        ([0.0, 0.65, -12.0], [3.2, 1.3, 1.4], 'barrier', '#807c6d'),
    ]:
        m.box(p, s, mat, col)

    for tx, tz in [(-26, -24), (26, 24), (-26, 22), (26, -22), (-10, 2), (10, -2)]:
        m.tree(tx, tz, 4.0, '#436e36', 2.0)
    m.dec('plane', [-23.0, 0.02, -10.5], [5.8, 5.8], '#6b6759', 'tile')
    m.dec('plane', [23.0, 0.02, 10.5], [5.8, 5.8], '#6b6759', 'tile')

    m.set_spawns(
        [[-12, 31], [-6, 31], [0, 31], [6, 31], [12, 31]],
        [[-12, -31], [-6, -31], [0, -31], [6, -31], [12, -31]],
        yaw_a=0.0,
        yaw_b=math.pi,
    )

    m.set_blueprint({
        "version": "2.0",
        "archetype": "central-courtyard-jungle-temple",
        "tacticalProfile": "central-sanctuary-and-surrounding-galleries",
        "footprint": {
            "shape": "temple-courtyard-compound",
            "width": 76,
            "depth": 76,
            "areaRatio": 0.76,
            "polygon": [[-28, -38], [38, -38], [38, 28], [28, 28], [28, 38], [-38, 38], [-38, -28], [-28, -28]],
            "carvedZones": ["NW Jungle Ruins", "SE Jungle Ruins"],
        },
        "bombSites": [
            {"id": "A", "name": "Hành lang Tượng đá Tây", "x": -23.0, "y": 0.0, "z": -10.5, "radius": 4.5},
            {"id": "B", "name": "Hành lang Tượng đá Đông", "x": 23.0, "y": 0.0, "z": 10.5, "radius": 4.5},
        ],
        "routes": [
            {"id": "west_gallery", "name": "Hành lang Rêu phong Tây", "laneType": "main", "lengthM": 58, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[-12, 0, 31], [-23, 0, 14], [-23, 0, 0], [-23, 0, -10.5]]},
            {"id": "central_sanctuary", "name": "Sân nghi lễ & Tháp Đền", "laneType": "vertical", "lengthM": 64, "minWidthM": 4.0, "maxElevationM": 2.4,
             "waypoints": [[0, 0, 31], [0, 0, 10], [0, 2.4, 0], [0, 0, -10], [0, 0, -31]]},
            {"id": "east_gallery", "name": "Hành lang Rêu phong Đông", "laneType": "main", "lengthM": 58, "minWidthM": 4.0, "maxElevationM": 0.0,
             "waypoints": [[12, 0, -31], [23, 0, -14], [23, 0, 0], [23, 0, 10.5]]},
        ],
        "elevationZones": [
            {"id": "central_temple_terrace", "elevationM": 2.4, "desc": "Đỉnh tháp trung tâm sân nghi lễ"},
        ],
        "ambushSpots": [[0, 2.4, 0], [-15.5, 0, 0], [15.5, 0, 0], [-8.5, 0, 14]],
        "chokePoints": [[-15.5, 0], [15.5, 0], [0, 18], [0, -18]],
        "sightlines": [
            {"from": "spawnA", "to": "spawnB", "blocked": True, "blocker": "Stone Gate Screens + Central Temple Spire"},
        ],
        "landmarks": ["Stepped Temple Spire", "Stone Screens", "Jungle Trees", "Ceremonial Courtyard"],
    })
    return m


# ==============================================================================
# NÂNG CẤP 4 BẢN ĐỒ CÓ TEST ĐƯỜNG ĐI CỐ ĐỊNH + 17 BẢN ĐỒ CÒN LẠI (LOS = 0)
# ==============================================================================
def load_json_map(server_maps_dir, mid):
    with open(os.path.join(server_maps_dir, f'{mid}.json'), 'r', encoding='utf-8') as f:
        return json.load(f)


def save_json_map(server_maps_dir, client_maps_dir, mid, data):
    raw = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    for folder in (server_maps_dir, client_maps_dir):
        with open(os.path.join(folder, f'{mid}.json'), 'w', encoding='utf-8') as f:
            f.write(raw)


def _add_stairs_dict(boxes, fixed_coord, start_coord, direction, n, width, h_step, depth, mat, col, axis='z'):
    for i in range(n):
        h = round(h_step * (i + 1), 3)
        pos = round(start_coord + direction * (depth * i + depth * 0.5), 3)
        cy = round(h * 0.5, 3)
        if axis == 'z':
            boxes.append({"p": [fixed_coord, cy, pos], "s": [width, h, depth], "c": col, "m": mat})
        else:
            boxes.append({"p": [pos, cy, fixed_coord], "s": [depth, h, width], "c": col, "m": mat})


def _attach_blueprint_and_sites(d, archetype, routes=None, landmarks=None):
    boxes = d['boxes']
    size = d['size']
    spawns = d['spawns']
    if not d.get('bombSites'):
        ax, az = find_clear_point(boxes, size, -size * 0.18, -size * 0.16, spawns)
        bx, bz = find_clear_point(boxes, size, size * 0.18, size * 0.16, spawns)
        d['bombSites'] = [
            {"id": "A", "name": "Khu vực A", "x": ax, "y": 0.0, "z": az, "radius": 4.5},
            {"id": "B", "name": "Khu vực B", "x": bx, "y": 0.0, "z": bz, "radius": 4.5},
        ]
    if not d.get('blueprint'):
        spA = spawns['A']['points'][2]
        spB = spawns['B']['points'][2]
        sA, sB = d['bombSites'][0], d['bombSites'][1]
        d['blueprint'] = {
            "version": "2.0",
            "archetype": archetype,
            "tacticalProfile": "zero-spawn-los-multi-lane",
            "bombSites": d['bombSites'],
            "routes": routes or [
                {"id": "west_lane", "name": "Cánh Tây", "laneType": "main", "lengthM": int(size * 0.8), "minWidthM": 3.5, "maxElevationM": 0.0,
                 "waypoints": [[spA[0], 0, spA[1]], [sA['x'], 0, sA['z']], [spB[0], 0, spB[1]]]},
                {"id": "mid_lane", "name": "Trung tâm", "laneType": "mid", "lengthM": int(size * 0.8), "minWidthM": 3.5, "maxElevationM": 0.0,
                 "waypoints": [[spA[0], 0, spA[1]], [0, 0, 0], [spB[0], 0, spB[1]]]},
                {"id": "east_lane", "name": "Cánh Đông", "laneType": "main", "lengthM": int(size * 0.8), "minWidthM": 3.5, "maxElevationM": 0.0,
                 "waypoints": [[spA[0], 0, spA[1]], [sB['x'], 0, sB['z']], [spB[0], 0, spB[1]]]},
            ],
            "sightlines": [{"from": "spawnA", "to": "spawnB", "blocked": True}],
            "landmarks": landmarks or [d.get('name', d['id'])],
        }


def _block_remaining_los(d, style_mat='stone', style_col='#7a7d82', forbidden_fn=None):
    """Places theme-matched tall cover blocks along remaining spawn-to-spawn sightlines until LOS == 0."""
    boxes = d['boxes']
    spawns = d['spawns']
    size = d['size']
    all_sp = spawns['A']['points'] + spawns['B']['points']
    guard = 0
    while guard < 18:
        exposed = exposed_spawn_los_pairs(boxes, spawns)
        if not exposed:
            break
        guard += 1
        a, b = exposed[0]
        # Chọn điểm dọc theo tia tầm t = 0.35..0.65 không đụng spawn hoặc vùng cấm
        placed = False
        for t in (0.5, 0.38, 0.62, 0.32, 0.68, 0.44, 0.56):
            cx = round(a[0] + (b[0] - a[0]) * t, 2)
            cz = round(a[1] + (b[1] - a[1]) * t, 2)
            w, h, dep = 4.0, 2.7, 2.0
            # Không đặt lên điểm spawn hay sát rìa tường
            if any(abs(cx - sx) < w * 0.5 + 2.4 and abs(cz - sz) < dep * 0.5 + 2.4 for sx, sz in all_sp):
                continue
            if abs(cx) + w * 0.5 > size * 0.5 - 2.0 or abs(cz) + dep * 0.5 > size * 0.5 - 2.0:
                continue
            if forbidden_fn and forbidden_fn(cx, cz, w, dep):
                continue
            # Nếu còn trùng hộp lớn, lùi nhẹ hoặc thu gọn
            boxes.append({"p": [cx, round(h * 0.5, 2), cz], "s": [w, h, dep], "c": style_col, "m": style_mat})
            placed = True
            break
        if not placed:
            # Fallback nhỏ gọn hơn tại t=0.5
            cx = round((a[0] + b[0]) * 0.5, 2)
            cz = round((a[1] + b[1]) * 0.5, 2)
            boxes.append({"p": [cx, 1.35, cz], "s": [2.2, 2.7, 1.6], "c": style_col, "m": style_mat})


def upgrade_special_test_maps(server_maps_dir, client_maps_dir):
    """Upgrades bridge, giza, greatwall, warehouse with LOS=0 + blueprint while keeping client/test/maps.mjs routes 100% intact."""
    # 1. BRIDGE: test walks straight along x=1.5 from z=36 -> z<-20 with ZERO obstacles in x in [0.95, 2.05]!
    bridge = load_json_map(server_maps_dir, 'bridge')
    # Thêm vật cản 2.6m trên làn x <= 0.95 và x >= 2.05 để chặn sạch 100% tia spawn-to-spawn
    bridge_covers = [
        {"p": [-4.8, 1.3, 22.0], "s": [5.2, 2.6, 2.6], "c": "#2c6e7a", "m": "container"},
        {"p": [4.8, 1.3, 22.0], "s": [5.2, 2.6, 2.6], "c": "#c45b2b", "m": "container"},
        {"p": [-0.5, 1.3, 12.0], "s": [2.9, 2.6, 2.6], "c": "#345275", "m": "container"},
        {"p": [-0.5, 1.3, 0.0], "s": [2.9, 2.6, 2.6], "c": "#8f462d", "m": "container"},
        {"p": [4.8, 1.3, 0.0], "s": [5.2, 2.6, 2.6], "c": "#2e6656", "m": "container"},
        {"p": [-0.5, 1.3, -12.0], "s": [2.9, 2.6, 2.6], "c": "#5b6b75", "m": "container"},
        {"p": [-4.8, 1.3, -22.0], "s": [5.2, 2.6, 2.6], "c": "#c48d2b", "m": "container"},
        {"p": [4.8, 1.3, -22.0], "s": [5.2, 2.6, 2.6], "c": "#2c6e7a", "m": "container"},
    ]
    bridge['boxes'].extend(bridge_covers)
    # Kiểm tra nốt mọi tia còn sót (tránh vùng x in [0.95, 2.05])
    _block_remaining_los(
        bridge,
        style_mat='container',
        style_col='#495d6e',
        forbidden_fn=lambda cx, cz, w, dep: not (cx + w * 0.5 < 0.98 or cx - w * 0.5 > 2.02),
    )
    bridge['bombSites'] = [
        {"id": "A", "name": "Trụ Cầu Bắc", "x": -5.5, "y": 0.0, "z": -12.5, "radius": 4.2},
        {"id": "B", "name": "Trụ Cầu Nam", "x": 5.5, "y": 0.0, "z": 12.5, "radius": 4.2},
    ]
    _attach_blueprint_and_sites(bridge, 'strategic-suspension-bridge', landmarks=['Golden Gate Twin Towers', 'Suspension Cables', 'Cargo Containers'])
    save_json_map(server_maps_dir, client_maps_dir, 'bridge', bridge)

    # 2. GIZA: test walks (-22, 0) yaw=0 up pyramid (-22, -14). Keep x in [-24, -20], z in [-26, 2] untouched!
    giza = load_json_map(server_maps_dir, 'giza')
    giza['boxes'].extend([
        {"p": [-6.5, 1.35, 17.5], "s": [6.5, 2.7, 2.0], "c": "#c7a46a", "m": "stone"},
        {"p": [6.5, 1.35, -17.5], "s": [6.5, 2.7, 2.0], "c": "#c7a46a", "m": "stone"},
        {"p": [6.5, 1.35, 17.5], "s": [5.5, 2.7, 2.0], "c": "#bfa06a", "m": "stone"},
        {"p": [-6.5, 1.35, -17.5], "s": [5.5, 2.7, 2.0], "c": "#bfa06a", "m": "stone"},
    ])
    _block_remaining_los(
        giza,
        style_mat='stone',
        style_col='#c7a46a',
        forbidden_fn=lambda cx, cz, w, dep: abs(cx - (-22.0)) < w * 0.5 + 3.0 and -26.0 < cz < 4.0,
    )
    giza['bombSites'] = [
        {"id": "A", "name": "Tàn tích Cột Tây", "x": -16.0, "y": 0.0, "z": 12.0, "radius": 4.5},
        {"id": "B", "name": "Kim tự tháp Đông", "x": 16.0, "y": 0.0, "z": -12.0, "radius": 4.5},
    ]
    _attach_blueprint_and_sites(giza, 'desert-sphinx-courtyard', landmarks=['Stepped Pyramids', 'Central Sphinx', 'Colonnade Ruins', 'Oasis Palms'])
    save_json_map(server_maps_dir, client_maps_dir, 'giza', giza)

    # 3. GREATWALL: test walks (18, 15) yaw=0 up stairs at x=18, z=13.5..3.65! Keep x in [15.5, 20.5] clear!
    gw = load_json_map(server_maps_dir, 'greatwall')
    gw['boxes'].extend([
        {"p": [0.0, 1.5, 8.5], "s": [7.5, 3.0, 1.8], "c": "#8f8f86", "m": "brick"},
        {"p": [0.0, 1.5, -8.5], "s": [7.5, 3.0, 1.8], "c": "#8f8f86", "m": "brick"},
        {"p": [-24.0, 1.5, 8.5], "s": [6.5, 3.0, 1.8], "c": "#8f8f86", "m": "brick"},
        {"p": [24.0, 1.5, -8.5], "s": [6.5, 3.0, 1.8], "c": "#8f8f86", "m": "brick"},
    ])
    _block_remaining_los(
        gw,
        style_mat='brick',
        style_col='#8f8f86',
        forbidden_fn=lambda cx, cz, w, dep: abs(cx - 18.0) < w * 0.5 + 2.5 and -2.0 < cz < 18.0,
    )
    gw['bombSites'] = [
        {"id": "A", "name": "Cổng Tây Trường Thành", "x": -24.0, "y": 0.0, "z": -12.0, "radius": 4.5},
        {"id": "B", "name": "Cổng Đông Trường Thành", "x": 24.0, "y": 0.0, "z": 12.0, "radius": 4.5},
    ]
    _attach_blueprint_and_sites(gw, 'greatwall-bastion-split', landmarks=['Great Wall Battlements', 'Twin Watchtowers', 'Red Gate Pavilions'])
    save_json_map(server_maps_dir, client_maps_dir, 'greatwall', gw)

    # 4. WAREHOUSE: test walks (-22, 20) yaw=0 up catwalk stairs at x=-22! Keep x in [-24.5, -19.5] clear!
    wh = load_json_map(server_maps_dir, 'warehouse')
    wh['boxes'].extend([
        {"p": [-8.2, 1.3, 12.0], "s": [4.8, 2.6, 2.2], "c": "#46525c", "m": "container"},
        {"p": [8.2, 1.3, -12.0], "s": [4.8, 2.6, 2.2], "c": "#6a4a3a", "m": "container"},
    ])
    _block_remaining_los(
        wh,
        style_mat='container',
        style_col='#46525c',
        forbidden_fn=lambda cx, cz, w, dep: abs(cx - (-22.0)) < w * 0.5 + 2.4 and -18.0 < cz < 22.0,
    )
    wh['bombSites'] = [
        {"id": "A", "name": "Phòng Bảo vệ Tây", "x": -15.0, "y": 0.0, "z": -10.5, "radius": 4.2},
        {"id": "B", "name": "Kho Container Đông", "x": 15.0, "y": 0.0, "z": 10.5, "radius": 4.2},
    ]
    _attach_blueprint_and_sites(wh, 'classic-industrial-warehouse', landmarks=['Dual Steel Catwalks', 'Guard Offices', 'Stacked Containers'])
    save_json_map(server_maps_dir, client_maps_dir, 'warehouse', wh)


THEME_BLOCKER_STYLE = {
    'hoguom': ('stone', '#918e84', 'classic-lake-plaza'),
    'paris': ('stone', '#b8b0a0', 'eiffel-boulevard'),
    'rome': ('stone', '#b8a88e', 'roman-colosseum-arena'),
    'halong': ('stone', '#5f6b64', 'karst-bay-pier'),
    'hue': ('brick', '#8c3b2f', 'imperial-citadel-courtyard'),
    'danang': ('concrete', '#848c94', 'coastal-river-bridge'),
    'dalat': ('wood', '#735032', 'pine-highland-chalets'),
    'phuquoc': ('container', '#2d6878', 'tropical-island-harbor'),
    'mocchau': ('wood', '#6e5034', 'tea-hill-valley'),
    'fuji': ('wood', '#8a3529', 'shrine-mountain-pass'),
    'petra': ('stone', '#b37152', 'rose-canyon-ruins'),
    'machupicchu': ('stone', '#7d7a6e', 'inca-cloud-terraces'),
    'santorini': ('plaster', '#e6e8ec', 'aegean-cliff-alley'),
    'london': ('brick', '#8a4638', 'thames-clock-square'),
    'newyork': ('container', '#4c5e70', 'midtown-avenue-plaza'),
    'seoul': ('wood', '#8a3c2d', 'palace-hanok-courtyard'),
    'rio': ('plaster', '#d48d46', 'favela-beachfront'),
}


def upgrade_remaining_standard_maps(server_maps_dir, client_maps_dir):
    """Upgrades all 17 remaining standard maps to have LOS=0, rich tactical cover, bombSites & blueprint."""
    for mid, (mat, col, arch) in THEME_BLOCKER_STYLE.items():
        p = os.path.join(server_maps_dir, f'{mid}.json')
        if not os.path.exists(p):
            continue
        d = load_json_map(server_maps_dir, mid)
        boxes = d['boxes']
        size = d['size']
        half = size * 0.5
        spawns = d['spawns']
        all_sp = spawns['A']['points'] + spawns['B']['points']

        # Thêm 4 cụm che chắn chiến thuật gần các cánh (chỉ thêm nếu vị trí thông thoáng & cách spawn >= 5m)
        flank_x = round(size * 0.22, 1)
        flank_z = round(size * 0.16, 1)
        tactical_props = [
            ([flank_x, 0.7, -flank_z], [2.4, 1.4, 1.8], 'crate', '#8a6b3e'),
            ([-flank_x, 0.7, flank_z], [2.4, 1.4, 1.8], 'crate', '#8a6b3e'),
            ([flank_x * 0.45, 1.35, -flank_z * 1.15], [4.2, 2.7, 1.8], mat, col),
            ([-flank_x * 0.45, 1.35, flank_z * 1.15], [4.2, 2.7, 1.8], mat, col),
        ]
        for pp, ps, pm, pc in tactical_props:
            if abs(pp[0]) + ps[0] * 0.5 > half - 2.0 or abs(pp[2]) + ps[2] * 0.5 > half - 2.0:
                continue
            if any(abs(pp[0] - sx) < ps[0] * 0.5 + 3.0 and abs(pp[2] - sz) < ps[2] * 0.5 + 3.0 for sx, sz in all_sp):
                continue
            boxes.append({"p": pp, "s": ps, "c": pc, "m": pm})

        # Đảm bảo LOS = 0 tuyệt đối
        _block_remaining_los(d, style_mat=mat, style_col=col)

        # Thêm vạch trang trí site & gắn bombSites + blueprint hợp lệ
        _attach_blueprint_and_sites(d, arch)
        if 'decor' not in d or d['decor'] is None:
            d['decor'] = []
        sA, sB = d['bombSites'][0], d['bombSites'][1]
        d['decor'].extend([
            {"k": "plane", "p": [sA['x'], 0.02, sA['z']], "s": [5.2, 5.2], "c": "#6b6f75", "m": "tile"},
            {"k": "plane", "p": [sB['x'], 0.02, sB['z']], "s": [5.2, 5.2], "c": "#6b6f75", "m": "tile"},
        ])
        save_json_map(server_maps_dir, client_maps_dir, mid, d)
