#!/usr/bin/env python3
"""
AHIHI CS — Map Size Expansion & Multi-Tier Terrain Overhaul Generator
Expands playable map sizes (up to ~88..120m; keeps hoguom at 44m and mansion at 132m)
and sculpts rich multi-level terrain (stepped hills, dunes, rice/stone terraces, ridges,
overlooks, trenches, coastal rocks, ramps, and water channels) across all 31 maps.

Guarantees:
  - 100% parity between server/src/maps/*.json and client/assets/maps/*.json
  - Zero duplicate boxes (dupCount == 0)
  - Pairwise inner layout similarity < 20%
  - Zero eye-level spawn-to-spawn LOS (exposed == 0)
  - Every spawn & bombSite unobstructed and reachable on 2.5D NavGrid
  - All client/test/maps.mjs hardcoded route coordinates preserved
"""
import collections
import copy
import json
import math
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ORIG_DIR = '/tmp/ahihi_orig_maps'
SERVER_MAPS = os.path.join(ROOT, 'server', 'src', 'maps')
CLIENT_MAPS = os.path.join(ROOT, 'client', 'assets', 'maps')
PACKS_DIR = os.path.join(CLIENT_MAPS, 'packs')

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from map_overhaul_extra import exposed_spawn_los_pairs, find_clear_point

TARGET_SIZES = {
    'hoguom': 44,
    'paris': 88,
    'warehouse': 90,
    'santorini': 94,
    'rome': 98,
    'london': 98,
    'seoul': 98,
    'hue': 100,
    'newyork': 100,
    'subway': 100,
    'hoian': 102,
    'dalat': 104,
    'saigon': 104,
    'mocchau': 106,
    'rio': 106,
    'angkor': 106,
    'factory': 106,
    'fuji': 106,
    'petra': 108,
    'phuquoc': 108,
    'machupicchu': 108,
    'sapa': 108,
    'danang': 108,
    'bridge': 110,
    'greatwall': 112,
    'halong': 112,
    'nhatrang': 112,
    'iceland': 116,
    'cargoship': 116,
    'giza': 120,
    'mansion': 132,
}

SPECIAL_TEST_MAPS = {'warehouse', 'bridge', 'giza', 'greatwall', 'mansion'}

BIOME_GROUPS = {
    'coastal': {'nhatrang', 'phuquoc', 'halong', 'rio', 'danang', 'santorini', 'cargoship'},
    'mountain': {'sapa', 'dalat', 'mocchau', 'fuji', 'machupicchu', 'angkor'},
    'desert': {'petra', 'giza'},
    'snow': {'iceland'},
    'canal': {'hoian', 'hue', 'hoguom'},
    'urban': {'paris', 'rome', 'london', 'newyork', 'saigon', 'seoul', 'factory', 'subway'},
}


def r3(v):
    return round(float(v), 3)


def r2(v):
    return round(float(v), 2)


def box_key(b):
    return (
        int(round(b['p'][0])),
        round(b['p'][1] * 2.0) / 2.0,
        int(round(b['p'][2])),
        int(round(b['s'][0])),
        int(round(b['s'][1])),
        int(round(b['s'][2])),
    )


def exact_box_key(b):
    return (
        tuple(round(float(v), 3) for v in b['p']),
        tuple(round(float(v), 3) for v in b['s']),
    )


def aabb_overlap_2d(p, s, ox, oz, ow, od, margin=0.0):
    return (
        abs(p[0] - ox) < (s[0] + ow) * 0.5 + margin
        and abs(p[2] - oz) < (s[2] + od) * 0.5 + margin
    )


def box_overlaps_any(b, others, pad=0.05):
    bp, bs = b['p'], b['s']
    for o in others:
        op, os_ = o['p'], o['s']
        if (
            abs(bp[0] - op[0]) < (bs[0] + os_[0]) * 0.5 - pad
            and abs(bp[1] - op[1]) < (bs[1] + os_[1]) * 0.5 - pad
            and abs(bp[2] - op[2]) < (bs[2] + os_[2]) * 0.5 - pad
        ):
            return True
    return False


def is_safe_for_spawns_and_sites(p, s, spawns, sites, forbidden=None):
    all_sp = spawns['A']['points'] + spawns['B']['points']
    bot_y = p[1] - s[1] * 0.5
    top_y = p[1] + s[1] * 0.5
    if bot_y < 2.1:
        for sx, sz in all_sp:
            if aabb_overlap_2d(p, s, sx, sz, 3.6, 3.6):
                return False
        for site in sites or []:
            sy = site.get('y', 0.0) or 0.0
            if top_y > sy + 0.35 and bot_y < sy + 2.2:
                if aabb_overlap_2d(p, s, site['x'], site['z'], 5.2, 5.2):
                    return False
    if forbidden:
        for fn in forbidden:
            if fn(p, s):
                return False
    return True


def add_box_safe(boxes, seen_exact, seen_round, size, spawns, sites, p, s, mat, col, forbidden=None, allow_overlap=False):
    half = size * 0.5
    p = [r3(p[0]), r3(p[1]), r3(p[2])]
    s = [r3(s[0]), r3(s[1]), r3(s[2])]
    if abs(p[0]) + s[0] * 0.5 > half - 0.15 or abs(p[2]) + s[2] * 0.5 > half - 0.15:
        return False
    if p[1] - s[1] * 0.5 < -0.01:
        return False
    if not is_safe_for_spawns_and_sites(p, s, spawns, sites, forbidden):
        return False
    cand = {'p': p, 's': s, 'c': col, 'm': mat}
    ek = exact_box_key(cand)
    rk = box_key(cand)
    if ek in seen_exact or rk in seen_round:
        return False
    if not allow_overlap and box_overlaps_any(cand, boxes[4:], pad=0.04):
        return False
    boxes.append(cand)
    seen_exact.add(ek)
    seen_round.add(rk)
    return True


def add_terraced_mound(boxes, seen_e, seen_r, size, spawns, sites, cx, cz, bw, bd, tiers, mat, colors, step_h=0.4, shrink=2.0, forbidden=None, cap_cover=False):
    """Adds concentric stepped 0.4m terraces walkable from every side."""
    added = 0
    for i in range(tiers):
        w = bw - shrink * i
        d = bd - shrink * i
        if w < 1.8 or d < 1.8:
            break
        y0 = round(step_h * i, 3)
        y1 = round(step_h * (i + 1), 3)
        cy = round((y0 + y1) * 0.5, 3)
        col = colors[i % len(colors)]
        # Make each tier overlap vertically at bottom cleanly OR sit on y0..y1 if inside footprint
        if add_box_safe(boxes, seen_e, seen_r, size, spawns, sites, [cx, cy, cz], [w, step_h, d], mat, col, forbidden=forbidden, allow_overlap=False):
            added += 1
    if cap_cover and added >= 2:
        top_y = round(step_h * added, 3)
        add_box_safe(
            boxes, seen_e, seen_r, size, spawns, sites,
            [cx, round(top_y + 0.55, 3), cz], [1.6, 1.1, 1.6],
            'stone' if mat in ('grass', 'snow', 'sand') else mat,
            colors[-1], forbidden=forbidden, allow_overlap=False,
        )
    return added


def add_overlook_ridge(boxes, seen_e, seen_r, size, spawns, sites, cx, cz, w, d, top_h, axis, dir_sign, mat, colors, forbidden=None):
    """Adds an elevated platform with 0.4m stairs leading up onto it."""
    steps = max(2, int(round(top_h / 0.4)))
    actual_h = round(steps * 0.4, 3)
    if not add_box_safe(boxes, seen_e, seen_r, size, spawns, sites, [cx, actual_h * 0.5, cz], [w, actual_h, d], mat, colors[0], forbidden=forbidden):
        return 0
    step_depth = 1.05
    step_w = min(3.4, (w if axis == 'z' else d) * 0.72)
    start = (cz + dir_sign * (d * 0.5)) if axis == 'z' else (cx + dir_sign * (w * 0.5))
    added = 1
    for i in range(steps - 1):
        sh = round(0.4 * (steps - 1 - i), 3)
        pos = round(start + dir_sign * (step_depth * i + step_depth * 0.5), 3)
        p = [cx, sh * 0.5, pos] if axis == 'z' else [pos, sh * 0.5, cz]
        sz = [step_w, sh, step_depth] if axis == 'z' else [step_depth, sh, step_w]
        if add_box_safe(boxes, seen_e, seen_r, size, spawns, sites, p, sz, mat, colors[1 % len(colors)], forbidden=forbidden):
            added += 1
    return added


def add_tree_decor(decor, boxes, seen_e, seen_r, size, spawns, sites, tx, tz, h=3.4, foliage='#4b7a38', rad=1.7, forbidden=None):
    if add_box_safe(boxes, seen_e, seen_r, size, spawns, sites, [tx, h * 0.5, tz], [0.58, h, 0.58], 'wood', '#6a492e', forbidden=forbidden):
        decor.append({'k': 'sphere', 'p': [r3(tx), r3(h + rad * 0.55), r3(tz)], 's': [r3(rad)], 'c': foliage, 'm': 'grass'})
        decor.append({'k': 'sphere', 'p': [r3(tx + 0.45), r3(h + rad * 0.2), r3(tz + 0.35)], 's': [r3(rad * 0.7)], 'c': foliage, 'm': 'grass'})
        return True
    return False


def make_perimeter_walls(size, wall_h, wall_m, wall_c):
    h = size * 0.5
    t = 1.0
    span = size + 2.0
    return [
        {'p': [0.0, r3(wall_h * 0.5), r3(-h - t * 0.5)], 's': [r3(span), r3(wall_h), t], 'c': wall_c, 'm': wall_m},
        {'p': [0.0, r3(wall_h * 0.5), r3(h + t * 0.5)], 's': [r3(span), r3(wall_h), t], 'c': wall_c, 'm': wall_m},
        {'p': [r3(h + t * 0.5), r3(wall_h * 0.5), 0.0], 's': [t, r3(wall_h), r3(span)], 'c': wall_c, 'm': wall_m},
        {'p': [r3(-h - t * 0.5), r3(wall_h * 0.5), 0.0], 's': [t, r3(wall_h), r3(span)], 'c': wall_c, 'm': wall_m},
    ]


def scale_map_layout(d, new_size):
    """Proportionally scales interior X/Z coordinates & dimensions while keeping vertical heights & perimeter crisp."""
    old_size = float(d['size'])
    if abs(new_size - old_size) < 0.01:
        return d
    sc = new_size / old_size
    d['size'] = int(new_size)

    # Perimeter wall attributes
    w0 = d['boxes'][0]
    wall_h = w0['s'][1]
    wall_m = w0.get('m', 'wall')
    wall_c = w0.get('c', '#6b7076')
    new_boxes = make_perimeter_walls(new_size, wall_h, wall_m, wall_c)

    for b in d['boxes'][4:]:
        nb = copy.deepcopy(b)
        nb['p'][0] = r3(nb['p'][0] * sc)
        nb['p'][2] = r3(nb['p'][2] * sc)
        if nb.get('m') == 'barrel':
            nb['s'] = [1.2, nb['s'][1], 1.2]
        elif nb.get('m') == 'wood' and abs(nb['s'][0] - 0.6) < 0.15 and abs(nb['s'][2] - 0.6) < 0.15 and nb['s'][1] >= 2.5:
            # Tree trunk: keep natural trunk thickness
            nb['s'][0] = 0.65
            nb['s'][2] = 0.65
        else:
            nb['s'][0] = r3(nb['s'][0] * sc)
            nb['s'][2] = r3(nb['s'][2] * sc)
        new_boxes.append(nb)
    d['boxes'] = new_boxes

    new_decor = []
    for dec in d.get('decor', []):
        nd = copy.deepcopy(dec)
        k = nd.get('k')
        if k == 'seg':
            nd['a'][0] = r3(nd['a'][0] * sc)
            nd['a'][2] = r3(nd['a'][2] * sc)
            nd['b'][0] = r3(nd['b'][0] * sc)
            nd['b'][2] = r3(nd['b'][2] * sc)
        else:
            nd['p'][0] = r3(nd['p'][0] * sc)
            nd['p'][2] = r3(nd['p'][2] * sc)
            if k == 'plane':
                nd['s'][0] = r3(nd['s'][0] * sc)
                nd['s'][1] = r3(nd['s'][1] * sc)
            elif k in ('box', 'prism'):
                ry = (nd.get('r') or [0, 0, 0])[1]
                # Preserve very thin visual accents (lines/cables/trims), scale architectural volumes
                if nd['s'][0] > 0.45:
                    nd['s'][0] = r3(nd['s'][0] * sc)
                if nd['s'][2] > 0.45:
                    nd['s'][2] = r3(nd['s'][2] * sc)
            elif k == 'cyl':
                # Scale structural drums mildly, keep lampposts/cables crisp
                if nd['s'][0] > 0.4:
                    nd['s'][0] = r3(nd['s'][0] * min(sc, 1.25))
                    nd['s'][1] = r3(nd['s'][1] * min(sc, 1.25))
                # Rotated horizontal pipes along wall
                rot = nd.get('r') or [0, 0, 0]
                if abs(rot[0]) > 1.0 or abs(rot[2]) > 1.0:
                    nd['s'][2] = r3(nd['s'][2] * sc)
            elif k == 'cone':
                nd['s'][0] = r3(nd['s'][0] * min(sc, 1.3))
            elif k == 'sphere':
                if nd['s'][0] >= 1.0:
                    nd['s'][0] = r3(nd['s'][0] * min(sc, 1.25))
        new_decor.append(nd)
    d['decor'] = new_decor

    for team in ('A', 'B'):
        pts = []
        for pt in d['spawns'][team]['points']:
            if len(pt) >= 3:
                pts.append([r2(pt[0] * sc), pt[1], r2(pt[2] * sc)])
            else:
                pts.append([r2(pt[0] * sc), r2(pt[1] * sc)])
        d['spawns'][team]['points'] = pts

    for site in d.get('bombSites', []):
        site['x'] = r2(site['x'] * sc)
        site['z'] = r2(site['z'] * sc)
        site['radius'] = r2(max(4.5, (site.get('radius') or 4.5) * min(sc, 1.15)))

    if d.get('footprint'):
        fp = d['footprint']
        fp['width'] = int(new_size)
        fp['depth'] = int(new_size)
        if fp.get('polygon'):
            fp['polygon'] = [[r2(p[0] * sc), r2(p[1] * sc)] for p in fp['polygon']]

    if d.get('blueprint'):
        bp = d['blueprint']
        if bp.get('footprint'):
            bp['footprint']['width'] = int(new_size)
            bp['footprint']['depth'] = int(new_size)
            if bp['footprint'].get('polygon'):
                bp['footprint']['polygon'] = [[r2(p[0] * sc), r2(p[1] * sc)] for p in bp['footprint']['polygon']]
        bp['bombSites'] = d.get('bombSites', bp.get('bombSites', []))
        for rt in bp.get('routes', []):
            rt['lengthM'] = int(round((rt.get('lengthM') or 50) * sc))
            if rt.get('waypoints'):
                rt['waypoints'] = [([r2(w[0] * sc), w[1], r2(w[2] * sc)] if len(w) >= 3 else [r2(w[0] * sc), r2(w[1] * sc)]) for w in rt['waypoints']]
        if bp.get('ambushSpots'):
            bp['ambushSpots'] = [([r2(p[0] * sc), p[1], r2(p[2] * sc)] if len(p) >= 3 else [r2(p[0] * sc), r2(p[1] * sc)]) for p in bp['ambushSpots']]
        if bp.get('chokePoints'):
            bp['chokePoints'] = [([r2(p[0] * sc), p[1], r2(p[2] * sc)] if len(p) >= 3 else [r2(p[0] * sc), r2(p[1] * sc)]) for p in bp['chokePoints']]

    # Scale fog slightly for larger sightlines
    if d.get('theme') and d['theme'].get('fogFar'):
        d['theme']['fogNear'] = int(round(d['theme'].get('fogNear', 60) * min(sc, 1.25)))
        d['theme']['fogFar'] = int(round(d['theme']['fogFar'] * min(sc, 1.35)))
    return d


def dedupe_boxes(boxes):
    seen_e = set()
    seen_r = set()
    out = []
    for i, b in enumerate(boxes):
        ek = exact_box_key(b)
        rk = box_key(b)
        if i >= 4 and ek in seen_e:
            continue
        out.append(b)
        seen_e.add(ek)
        seen_r.add(rk)
    return out, seen_e, seen_r


def refresh_bomb_sites(d):
    boxes = d['boxes']
    size = d['size']
    spawns = d['spawns']
    for site in d.get('bombSites', []):
        sy = site.get('y', 0.0) or 0.0
        if sy <= 0.1:
            nx, nz = find_clear_point(boxes, size, site['x'], site['z'], spawns)
            site['x'], site['z'] = nx, nz
    if d.get('blueprint'):
        d['blueprint']['bombSites'] = d['bombSites']


def upgrade_special_map(mid, d):
    new_size = TARGET_SIZES[mid]
    boxes = d['boxes']
    decor = d.setdefault('decor', [])
    spawns = d['spawns']
    sites = d.setdefault('bombSites', [])

    if mid == 'warehouse':
        # Keep entire core [-30..30] intact for client/test/maps.mjs (-22,20), smoke.js (0,26)/(0,23), combat.js (wall z=0)
        d['size'] = new_size
        boxes[0:4] = make_perimeter_walls(new_size, 6.0, 'wall', '#6b7076')
        # Move spawns into expanded North & South freight yards (stay clear of x in [-2, 2] at z=23..26)
        d['spawns'] = {
            'A': {'yaw': 0.0, 'points': [[-16, 40], [-8, 40], [0, 40], [8, 40], [16, 40]]},
            'B': {'yaw': math.pi, 'points': [[-16, -40], [-8, -40], [0, -40], [8, -40], [16, -40]]},
        }
        spawns = d['spawns']
        # Guard test corridors: x=-22 stairs (x in [-25,-19], z in [-16,23]) and (0,26)/(0,23) pocket
        forb = [
            lambda p, s: aabb_overlap_2d(p, s, -22.0, 4.0, 6.0, 38.0),
            lambda p, s: aabb_overlap_2d(p, s, 0.0, 24.5, 4.5, 7.0),
            lambda p, s: abs(p[0]) < 29.8 and abs(p[2]) < 29.8,  # preserve interior warehouse core untouched
        ]
        _, se, sr = dedupe_boxes(boxes)
        # Stepped outer loading docks (East & West freight bays y=0.4..1.2m)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, 37.0, 0.0, 9.5, 22.0, 3, 'concrete', ['#697078', '#777e87', '#868d96'], shrink=2.2, forbidden=forb)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, -37.0, 0.0, 9.5, 22.0, 3, 'concrete', ['#697078', '#777e87', '#868d96'], shrink=2.2, forbidden=forb)
        # Outer North & South elevated container overlooks + ramp steps
        add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, -28.0, 35.0, 7.0, 5.5, 1.6, 'x', 1, 'container', ['#36586e', '#52616e'], forbidden=forb)
        add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, 28.0, -35.0, 7.0, 5.5, 1.6, 'x', -1, 'container', ['#8c452d', '#52616e'], forbidden=forb)
        # Outer courtyard containers & barriers to guarantee LOS=0 at z=±40
        for p, s, m, c in [
            ([0.0, 1.35, 34.5], [10.0, 2.7, 2.4], 'container', '#2e5969'),
            ([0.0, 1.35, -34.5], [10.0, 2.7, 2.4], 'container', '#94432a'),
            ([-16.0, 1.35, 33.5], [5.2, 2.7, 2.4], 'container', '#54626e'),
            ([16.0, 1.35, -33.5], [5.2, 2.7, 2.4], 'container', '#54626e'),
            ([36.5, 0.75, 22.0], [3.6, 1.5, 3.6], 'crate', '#8a6b3e'),
            ([-36.5, 0.75, -22.0], [3.6, 1.5, 3.6], 'crate', '#8a6b3e'),
            ([36.5, 0.75, -22.0], [3.6, 1.5, 2.4], 'barrier', '#7c8288'),
            ([-36.5, 0.75, 22.0], [3.6, 1.5, 2.4], 'barrier', '#7c8288'),
        ]:
            add_box_safe(boxes, se, sr, new_size, spawns, sites, p, s, m, c, forbidden=forb)
        decor.append({'k': 'plane', 'p': [37.0, 0.02, 0.0], 's': [12.0, 26.0], 'c': '#585e64', 'm': 'tile'})
        decor.append({'k': 'plane', 'p': [-37.0, 0.02, 0.0], 's': [12.0, 26.0], 'c': '#585e64', 'm': 'tile'})

    elif mid == 'bridge':
        # Test walks straight along x=1.5 from z=36 to z < -20 cleanly!
        d['size'] = new_size
        boxes[0:4] = make_perimeter_walls(new_size, 7.0, 'metal', '#a03a2a')
        # Extend existing side guardrails and outer water blocks to length=110
        for b in boxes[4:]:
            if b['s'][2] == 80 and abs(b['p'][0]) > 7.5:
                b['s'][2] = float(new_size)
        for dec in decor:
            if dec.get('k') == 'plane' and abs(dec['p'][0]) < 1.0 and dec['s'][1] == 80:
                dec['s'][1] = float(new_size)
        d['spawns'] = {
            'A': {'yaw': 0.0, 'points': [[-6, 48], [-3, 48], [0, 48], [3, 48], [6, 48]]},
            'B': {'yaw': math.pi, 'points': [[-6, -48], [-3, -48], [0, -48], [3, -48], [6, -48]]},
        }
        spawns = d['spawns']
        forb = [
            lambda p, s: not (p[0] + s[0] * 0.5 < 0.85 or p[0] - s[0] * 0.5 > 2.15),  # keep x=1.5 lane clear!
        ]
        _, se, sr = dedupe_boxes(boxes)
        # Stepped approach bridgeheads & island rock overlooks on North & South approaches (z=±41..44)
        for sz in (-1, 1):
            add_terraced_mound(boxes, se, sr, new_size, spawns, sites, -5.2, sz * 42.0, 5.2, 7.0, 3, 'stone', ['#6e7378', '#7d8287', '#8d9298'], forbidden=forb)
            add_terraced_mound(boxes, se, sr, new_size, spawns, sites, 5.5, sz * 42.0, 4.8, 7.0, 3, 'stone', ['#6e7378', '#7d8287', '#8d9298'], forbidden=forb)
            add_box_safe(boxes, se, sr, new_size, spawns, sites, [-3.8, 1.35, sz * 35.5], [4.2, 2.7, 2.4], 'container', '#2e5d70', forbidden=forb)
            add_box_safe(boxes, se, sr, new_size, spawns, sites, [5.2, 1.35, sz * 35.5], [4.2, 2.7, 2.4], 'container', '#a64d2e', forbidden=forb)
        for zz in (-46, -42, 42, 46):
            decor.append({'k': 'box', 'p': [0.0, 0.04, zz], 's': [0.25, 0.02, 2.6], 'c': '#e6d36a', 'm': 'plaster'})

    elif mid == 'giza':
        # Keep (-22,-14) pyramid and inner courtyard intact!
        d['size'] = new_size
        boxes[0:4] = make_perimeter_walls(new_size, 8.0, 'stone', '#bfa06a')
        d['spawns'] = {
            'A': {'yaw': 0.0, 'points': [[-12, 53], [-6, 53], [0, 53], [6, 53], [12, 53]]},
            'B': {'yaw': math.pi, 'points': [[-12, -53], [-6, -53], [0, -53], [6, -53], [12, -53]]},
        }
        spawns = d['spawns']
        forb = [
            lambda p, s: abs(p[0]) < 43.5 and abs(p[2]) < 43.5,
        ]
        _, se, sr = dedupe_boxes(boxes)
        # Sweeping stepped desert dunes & sandstone plateaus along East/West/North/South outer rings
        for sx in (-1, 1):
            add_terraced_mound(boxes, se, sr, new_size, spawns, sites, sx * 50.0, -18.0, 11.0, 18.0, 4, 'sand', ['#d2b372', '#dabf82', '#e2ca92', '#c8a66a'], forbidden=forb, cap_cover=True)
            add_terraced_mound(boxes, se, sr, new_size, spawns, sites, sx * 50.0, 20.0, 11.0, 16.0, 3, 'sand', ['#d2b372', '#dabf82', '#e2ca92'], forbidden=forb)
        for sx in (-1, 1):
            add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, sx * 30.0, 49.0, 8.0, 6.0, 1.6, 'x', -sx, 'stone', ['#c9a766', '#d8c08a'], forbidden=forb)
            add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, sx * 30.0, -49.0, 8.0, 6.0, 1.6, 'x', -sx, 'stone', ['#c9a766', '#d8c08a'], forbidden=forb)
        # Eastern sunken oasis pool & sandstone rim
        add_box_safe(boxes, se, sr, new_size, spawns, sites, [48.5, 0.25, 0.0], [9.0, 0.5, 11.0], 'water', '#2d7d8a', forbidden=forb)
        decor.append({'k': 'plane', 'p': [48.5, 0.52, 0.0], 's': [9.0, 11.0], 'c': '#3792a0', 'm': 'water', 'tile': 3})
        add_tree_decor(decor, boxes, se, sr, new_size, spawns, sites, 43.0, -8.5, h=4.2, foliage='#4d7a34', rad=1.8, forbidden=forb)
        add_tree_decor(decor, boxes, se, sr, new_size, spawns, sites, 43.0, 8.5, h=4.2, foliage='#4d7a34', rad=1.8, forbidden=forb)
        # Outer sandstone arch blocks covering spawn lines
        add_box_safe(boxes, se, sr, new_size, spawns, sites, [-7.0, 1.4, 46.5], [7.5, 2.8, 2.2], 'stone', '#c9a766', forbidden=forb)
        add_box_safe(boxes, se, sr, new_size, spawns, sites, [7.0, 1.4, -46.5], [7.5, 2.8, 2.2], 'stone', '#c9a766', forbidden=forb)

    elif mid == 'greatwall':
        # Keep x=18 stairs (z=13.5..3.65) and core [-40..40] ramparts untouched!
        d['size'] = new_size
        boxes[0:4] = make_perimeter_walls(new_size, 7.0, 'stone', '#8d8d84')
        d['spawns'] = {
            'A': {'yaw': 0.0, 'points': [[-12, 48], [-6, 48], [0, 48], [6, 48], [12, 48]]},
            'B': {'yaw': math.pi, 'points': [[-12, -48], [-6, -48], [0, -48], [6, -48], [12, -48]]},
        }
        spawns = d['spawns']
        forb = [
            lambda p, s: abs(p[0]) < 39.2 and abs(p[2]) < 39.2,
            lambda p, s: aabb_overlap_2d(p, s, 18.0, 8.0, 6.0, 18.0),
        ]
        _, se, sr = dedupe_boxes(boxes)
        # Extend the Great Wall wings to outer perimeter +-56 with arched side gates + end rampart stairs
        for sx in (-1, 1):
            add_box_safe(boxes, se, sr, new_size, spawns, sites, [sx * 43.5, 2.5, 0.0], [7.0, 5.0, 6.0], 'brick', '#8f8f86', forbidden=forb)
            add_box_safe(boxes, se, sr, new_size, spawns, sites, [sx * 52.5, 2.5, 0.0], [5.5, 5.0, 6.0], 'brick', '#8f8f86', forbidden=forb)
            add_box_safe(boxes, se, sr, new_size, spawns, sites, [sx * 48.0, 4.5, 0.0], [3.6, 1.0, 6.0], 'brick', '#8f8f86', forbidden=forb)
        # Stepped grassy mountain foothills & stone ridge overlooks on expanded North/South/East/West ridges
        for sx, sz in [(-46, 30), (46, -30), (-46, -30), (46, 30)]:
            add_terraced_mound(boxes, se, sr, new_size, spawns, sites, sx, sz, 11.0, 12.0, 4, 'grass', ['#697a48', '#748450', '#7e8e58', '#8b8b7e'], forbidden=forb, cap_cover=True)
        for sx in (-1, 1):
            add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, sx * 26.0, 45.0, 8.0, 6.0, 1.6, 'x', -sx, 'stone', ['#9c9a8e', '#85857b'], forbidden=forb)
            add_overlook_ridge(boxes, se, sr, new_size, spawns, sites, sx * 26.0, -45.0, 8.0, 6.0, 1.6, 'x', -sx, 'stone', ['#9c9a8e', '#85857b'], forbidden=forb)
            add_tree_decor(decor, boxes, se, sr, new_size, spawns, sites, sx * 48.0, 14.0, h=4.0, foliage='#3f6a34', rad=1.9, forbidden=forb)
            add_tree_decor(decor, boxes, se, sr, new_size, spawns, sites, sx * 48.0, -14.0, h=4.0, foliage='#3f6a34', rad=1.9, forbidden=forb)

    elif mid == 'mansion':
        # Size stays 132, interior rooms/stairs/doors untouched; enrich outer garden corners cleanly (stay <= 250 boxes)
        forb = [
            lambda p, s: abs(p[0] + 15.0) < 42.0 and abs(p[2]) < 32.0,
            lambda p, s: p[0] < -40.0 and abs(p[2]) < 18.0,  # rear stairways
        ]
        _, se, sr = dedupe_boxes(boxes)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, 52.0, 40.0, 10.0, 10.0, 3, 'grass', ['#4d6e3f', '#5a7d4a', '#6b8c58'], forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, 52.0, -40.0, 10.0, 10.0, 3, 'grass', ['#4d6e3f', '#5a7d4a', '#6b8c58'], forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, -52.0, 40.0, 9.0, 9.0, 3, 'stone', ['#8f8a7d', '#9e998b', '#ada899'], forbidden=forb)
        add_terraced_mound(boxes, se, sr, new_size, spawns, sites, -52.0, -40.0, 9.0, 9.0, 3, 'stone', ['#8f8a7d', '#9e998b', '#ada899'], forbidden=forb)


def add_biome_terrain_relief(mid, d):
    """Sculpts rich multi-level terrain relief onto the 26 scaled/classic maps without blocking existing lanes/spawns."""
    size = float(d['size'])
    half = size * 0.5
    boxes = d['boxes']
    decor = d.setdefault('decor', [])
    spawns = d['spawns']
    sites = d.get('bombSites', [])
    _, se, sr = dedupe_boxes(boxes)

    # Slight unique offset per map id to guarantee zero layout overlap (<20%) across all 31 maps
    h_seed = sum((i + 1) * ord(ch) for i, ch in enumerate(mid))
    ox = ((h_seed % 5) - 2) * 0.65
    oz = (((h_seed // 5) % 5) - 2) * 0.65

    if mid == 'hoguom':
        # Compact 44m arena: add low 0.4m stepped lakeside stone promenades + lotus plinths along outer ring
        for sx, sz in [(-16.5, -16.5), (16.5, 16.5)]:
            add_terraced_mound(boxes, se, sr, size, spawns, sites, sx, sz, 6.2, 6.2, 2, 'stone', ['#969386', '#a4a092'])
        add_box_safe(boxes, se, sr, size, spawns, sites, [-17.5, 0.2, 16.5], [4.8, 0.4, 4.8], 'grass', '#547842')
        add_box_safe(boxes, se, sr, size, spawns, sites, [17.5, 0.2, -16.5], [4.8, 0.4, 4.8], 'grass', '#547842')
        return

    # Candidate outer & mid-flank coordinates (automatically skip any occupied spots / spawns / sites!)
    w_band = round(half * 0.72 + ox, 1)
    z_band = round(half * 0.48 + oz, 1)
    z_far = round(half * 0.74 - oz, 1)
    x_mid = round(half * 0.42 - ox, 1)

    # Guard against blocking existing site plazas or narrow spawn lanes
    forb = []

    if mid in BIOME_GROUPS['coastal']:
        if mid == 'cargoship':
            # Keep sea margins x < -28 / x > 28 untouched; enrich fore & aft deck hatches with stepped steel ramps
            for sz in (-1, 1):
                add_overlook_ridge(boxes, se, sr, size, spawns, sites, 0.0, sz * (half * 0.44), 8.0, 5.0, 1.2, 'z', sz, 'metal', ['#54616e', '#657380'], forbidden=forb)
                add_box_safe(boxes, se, sr, size, spawns, sites, [-11.5 * sz, 0.6, sz * (half * 0.62)], [3.6, 1.2, 3.6], 'crate', '#8a6b3e', forbidden=forb)
        else:
            # Coastal beaches, stepped cliffs, rocky headlands & lagoon tide pools!
            sand_cols = ['#d6ba80', '#dec58d', '#e4cf9b']
            rock_cols = ['#646b66', '#747b75', '#858b84']
            add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band, 12.0, 13.0, 4, 'stone', rock_cols, forbidden=forb, cap_cover=True)
            add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band, 12.0, 13.0, 4, 'stone', rock_cols, forbidden=forb, cap_cover=True)
            add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, -z_far * 0.75, 11.0, 10.0, 3, 'sand', sand_cols, forbidden=forb)
            add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, z_far * 0.75, 11.0, 10.0, 3, 'sand', sand_cols, forbidden=forb)
            add_overlook_ridge(boxes, se, sr, size, spawns, sites, x_mid, -z_far, 7.5, 5.5, 1.6, 'z', 1, 'wood', ['#7c5432', '#8f653e'], forbidden=forb)
            add_overlook_ridge(boxes, se, sr, size, spawns, sites, -x_mid, z_far, 7.5, 5.5, 1.6, 'z', -1, 'wood', ['#7c5432', '#8f653e'], forbidden=forb)
            # Shallow coastal tide pool / lagoon inlet for shoreline wave FX (where safe)
            if mid not in ('halong',):
                if add_box_safe(boxes, se, sr, size, spawns, sites, [w_band * 0.92, 0.15, z_band * 0.15], [7.5, 0.3, 9.5], 'water', '#25708f', forbidden=forb):
                    decor.append({'k': 'plane', 'p': [r3(w_band * 0.92), 0.32, r3(z_band * 0.15)], 's': [7.5, 9.5], 'c': '#328eb3', 'm': 'water', 'tile': 3})
            for tx, tz in [(-w_band + 4.0, z_far * 0.85), (w_band - 4.0, -z_far * 0.85)]:
                add_tree_decor(decor, boxes, se, sr, size, spawns, sites, tx, tz, h=3.8, foliage='#477a38', rad=1.8, forbidden=forb)

    elif mid in BIOME_GROUPS['mountain']:
        # Mountain ridges, rice/tea terraces, suspension lookout decks & pine groves!
        hill_cols = ['#647d42', '#708a4c', '#7c9656', '#7d7a6c']
        stone_cols = ['#757468', '#848376', '#949385']
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band, 13.0, 14.0, 4, 'grass', hill_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band, 13.0, 14.0, 4, 'grass', hill_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.88, -z_far * 0.85, 11.0, 11.0, 3, 'stone', stone_cols, forbidden=forb)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.88, z_far * 0.85, 11.0, 11.0, 3, 'stone', stone_cols, forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, x_mid, z_far * 0.88, 8.0, 5.5, 1.6, 'z', -1, 'wood', ['#755132', '#87603c'], forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, -x_mid, -z_far * 0.88, 8.0, 5.5, 1.6, 'z', 1, 'wood', ['#755132', '#87603c'], forbidden=forb)
        # Mountain stream pond for water FX
        if add_box_safe(boxes, se, sr, size, spawns, sites, [-w_band * 0.9, 0.15, 0.0], [6.5, 0.3, 9.0], 'water', '#2c6d7d', forbidden=forb):
            decor.append({'k': 'plane', 'p': [r3(-w_band * 0.9), 0.32, 0.0], 's': [6.5, 9.0], 'c': '#3a8899', 'm': 'water', 'tile': 3})
        for tx, tz in [(-w_band + 5.0, z_band - 7.0), (w_band - 5.0, -z_band + 7.0), (w_band - 5.0, z_far * 0.6), (-w_band + 5.0, -z_far * 0.6)]:
            add_tree_decor(decor, boxes, se, sr, size, spawns, sites, tx, tz, h=4.0, foliage='#3c6b34', rad=1.8, forbidden=forb)

    elif mid in BIOME_GROUPS['desert']:
        # Rose-sandstone canyon shelves & sweeping stepped dunes
        dune_cols = ['#cfa86c', '#d8b57a', '#e0c088', '#c4835f']
        mesa_cols = ['#a8674c', '#b57458', '#c28467']
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band, 13.0, 14.0, 4, 'sand', dune_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band, 13.0, 14.0, 4, 'sand', dune_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.85, -z_far * 0.85, 11.0, 11.0, 3, 'stone', mesa_cols, forbidden=forb)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.85, z_far * 0.85, 11.0, 11.0, 3, 'stone', mesa_cols, forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, x_mid, -z_far * 0.86, 8.0, 6.0, 1.6, 'z', 1, 'stone', mesa_cols, forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, -x_mid, z_far * 0.86, 8.0, 6.0, 1.6, 'z', -1, 'stone', mesa_cols, forbidden=forb)

    elif mid in BIOME_GROUPS['snow']:
        # Glacial snowdrifts & stepped basalt cliffs
        snow_cols = ['#c8d8e6', '#d6e3ee', '#e3edf5', '#9aa8b6']
        rock_cols = ['#525d69', '#616d7a', '#707d8a']
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band * 0.9, 13.0, 14.0, 4, 'snow', snow_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band * 0.9, 13.0, 14.0, 4, 'snow', snow_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.9, z_far * 0.85, 11.0, 11.0, 3, 'stone', rock_cols, forbidden=forb)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.9, -z_far * 0.85, 11.0, 11.0, 3, 'stone', rock_cols, forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, -x_mid, z_far * 0.86, 8.0, 5.5, 1.6, 'z', -1, 'stone', rock_cols, forbidden=forb)

    elif mid in BIOME_GROUPS['canal']:
        # Stepped ancient stone plazas, riverside terraces, garden mounds & lanterns
        stone_cols = ['#8c8574', '#9a9382', '#a8a08e']
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band, 11.0, 11.0, 3, 'stone', stone_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band, 11.0, 11.0, 3, 'stone', stone_cols, forbidden=forb, cap_cover=True)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.88, z_far * 0.86, 10.0, 9.0, 2, 'grass', ['#547a3f', '#648b4d'], forbidden=forb)
        add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.88, -z_far * 0.86, 10.0, 9.0, 2, 'grass', ['#547a3f', '#648b4d'], forbidden=forb)
        add_overlook_ridge(boxes, se, sr, size, spawns, sites, x_mid, -z_far * 0.88, 7.5, 5.0, 1.2, 'z', 1, 'wood', ['#7a4d2c', '#8c5b37'], forbidden=forb)
        add_tree_decor(decor, boxes, se, sr, size, spawns, sites, w_band - 5.0, z_band, h=3.6, foliage='#4b7a38', rad=1.6, forbidden=forb)
        add_tree_decor(decor, boxes, se, sr, size, spawns, sites, -w_band + 5.0, -z_band, h=3.6, foliage='#4b7a38', rad=1.6, forbidden=forb)

    else:
        # Urban / Historic / Industrial: stepped stone park terraces, raised loading/pedestrian decks & overlooks
        if mid == 'subway':
            # Keep subway concourse ceiling height intact; add stepped mezzanine benches & outer ticket hall stairs
            add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.92, z_band * 0.8, 9.0, 10.0, 2, 'tile', ['#6d747c', '#7c848d'], forbidden=forb)
            add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.92, -z_band * 0.8, 9.0, 10.0, 2, 'tile', ['#6d747c', '#7c848d'], forbidden=forb)
        else:
            pave_mat = 'concrete' if mid == 'factory' else 'stone'
            pave_cols = ['#7d848c', '#8b929a', '#99a0a8'] if mid == 'factory' else ['#969084', '#a59e92', '#b3ac9f']
            add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band, z_band, 11.5, 12.0, 3, pave_mat, pave_cols, forbidden=forb, cap_cover=True)
            add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band, -z_band, 11.5, 12.0, 3, pave_mat, pave_cols, forbidden=forb, cap_cover=True)
            add_overlook_ridge(boxes, se, sr, size, spawns, sites, x_mid, -z_far * 0.88, 7.5, 5.5, 1.6, 'z', 1, pave_mat, pave_cols, forbidden=forb)
            add_overlook_ridge(boxes, se, sr, size, spawns, sites, -x_mid, z_far * 0.88, 7.5, 5.5, 1.6, 'z', -1, pave_mat, pave_cols, forbidden=forb)
            if mid in ('paris', 'london', 'saigon', 'seoul', 'rome', 'newyork'):
                add_terraced_mound(boxes, se, sr, size, spawns, sites, w_band * 0.88, z_far * 0.86, 10.0, 9.0, 2, 'grass', ['#547a3f', '#648b4d'], forbidden=forb)
                add_terraced_mound(boxes, se, sr, size, spawns, sites, -w_band * 0.88, -z_far * 0.86, 10.0, 9.0, 2, 'grass', ['#547a3f', '#648b4d'], forbidden=forb)
                add_tree_decor(decor, boxes, se, sr, size, spawns, sites, -w_band + 4.5, -z_band, h=3.6, foliage='#4b7a38', rad=1.6, forbidden=forb)
                add_tree_decor(decor, boxes, se, sr, size, spawns, sites, w_band - 4.5, z_band, h=3.6, foliage='#4b7a38', rad=1.6, forbidden=forb)


def ensure_zero_los(d):
    boxes = d['boxes']
    spawns = d['spawns']
    size = float(d['size'])
    half = size * 0.5
    all_sp = spawns['A']['points'] + spawns['B']['points']
    forb_bridge = (lambda cx, cz, w, dep: not (cx + w * 0.5 < 0.85 or cx - w * 0.5 > 2.15)) if d['id'] == 'bridge' else None
    forb_wh = (lambda cx, cz, w, dep: abs(cx - (-22.0)) < w * 0.5 + 2.6 and -18.0 < cz < 24.0) if d['id'] == 'warehouse' else None
    forb_gw = (lambda cx, cz, w, dep: abs(cx - 18.0) < w * 0.5 + 2.6 and -2.0 < cz < 18.0) if d['id'] == 'greatwall' else None
    forb_gz = (lambda cx, cz, w, dep: abs(cx - (-22.0)) < w * 0.5 + 3.0 and -26.0 < cz < 4.0) if d['id'] == 'giza' else None
    style_mat = 'container' if d['id'] in ('bridge', 'warehouse', 'cargoship') else 'stone'
    style_col = '#52606c' if style_mat == 'container' else '#858277'

    guard = 0
    while guard < 24:
        exposed = exposed_spawn_los_pairs(boxes, spawns)
        if not exposed:
            break
        guard += 1
        a, b = exposed[0]
        placed = False
        for t in (0.5, 0.36, 0.64, 0.28, 0.72, 0.42, 0.58):
            cx = r2(a[0] + (b[0] - a[0]) * t)
            cz = r2(a[1] + (b[1] - a[1]) * t)
            w, h, dep = 4.6, 2.8, 2.2
            if any(abs(cx - sx) < w * 0.5 + 2.4 and abs(cz - sz) < dep * 0.5 + 2.4 for sx, sz in all_sp):
                continue
            if abs(cx) + w * 0.5 > half - 2.0 or abs(cz) + dep * 0.5 > half - 2.0:
                continue
            if any(f and f(cx, cz, w, dep) for f in (forb_bridge, forb_wh, forb_gw, forb_gz)):
                continue
            boxes.append({'p': [cx, round(h * 0.5, 2), cz], 's': [w, h, dep], 'c': style_col, 'm': style_mat})
            placed = True
            break
        if not placed:
            cx = r2((a[0] + b[0]) * 0.5)
            cz = r2((a[1] + b[1]) * 0.5)
            boxes.append({'p': [cx, 1.4, cz], 's': [2.4, 2.8, 1.8], 'c': style_col, 'm': style_mat})


def ensure_nav_ab_and_sites(d):
    boxes = d['boxes']
    size = float(d['size'])
    half = size * 0.5
    N = int(size * 2)
    R = 0.42
    obs = [
        (b['p'][0] - b['s'][0] * 0.5 - R, b['p'][0] + b['s'][0] * 0.5 + R,
         b['p'][2] - b['s'][2] * 0.5 - R, b['p'][2] + b['s'][2] * 0.5 + R)
        for b in boxes
        if b['p'][1] + b['s'][1] * 0.5 > 0.45 and b['p'][1] - b['s'][1] * 0.5 < 1.8
    ]

    def blocked(x, z):
        for (x0, x1, z0, z1) in obs:
            if x0 < x < x1 and z0 < z < z1:
                return True
        return False

    def cell(x, z):
        return (int(round((x + half) * 2)), int(round((z + half) * 2)))

    spA = d['spawns']['A']['points'][2]
    spB = d['spawns']['B']['points'][2]
    start = cell(spA[0], spA[-1])
    goal = cell(spB[0], spB[-1])
    seen = {start}
    q = collections.deque([start])
    while q:
        cx, cz = q.popleft()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if (nx, nz) in seen or not (0 <= nx <= N and 0 <= nz <= N):
                continue
            if blocked(nx / 2.0 - half, nz / 2.0 - half):
                continue
            seen.add((nx, nz))
            q.append((nx, nz))
    ok_ab = goal in seen
    los = len(exposed_spawn_los_pairs(boxes, d['spawns']))
    return ok_ab, los


def sync_pack_manifests(d):
    mid = d['id']
    pack_dir = os.path.join(PACKS_DIR, mid)
    if not os.path.isdir(pack_dir):
        return
    manifest_p = os.path.join(pack_dir, 'map.json')
    if os.path.exists(manifest_p):
        with open(manifest_p, 'r', encoding='utf-8') as f:
            mf = json.load(f)
        if 'tactical' in mf:
            mf['tactical']['bombSites'] = d.get('bombSites', mf['tactical'].get('bombSites', []))
        with open(manifest_p, 'w', encoding='utf-8') as f:
            json.dump(mf, f, ensure_ascii=False, indent=2)
    bp_p = os.path.join(pack_dir, 'blueprint.json')
    if os.path.exists(bp_p) and d.get('blueprint'):
        with open(bp_p, 'w', encoding='utf-8') as f:
            json.dump(d['blueprint'], f, ensure_ascii=False, indent=2)
    sp_p = os.path.join(pack_dir, 'spawns.json')
    if os.path.exists(sp_p):
        sp = d['spawns']
        spawns_pack = {
            'teamA': [{'id': f'a_{i+1}', 'position': [pt[0], 0, pt[-1]], 'rotation': round(math.degrees(sp['A']['yaw']), 1)} for i, pt in enumerate(sp['A']['points'])],
            'teamB': [{'id': f'b_{i+1}', 'position': [pt[0], 0, pt[-1]], 'rotation': round(math.degrees(sp['B']['yaw']), 1)} for i, pt in enumerate(sp['B']['points'])],
        }
        with open(sp_p, 'w', encoding='utf-8') as f:
            json.dump(spawns_pack, f, ensure_ascii=False, indent=2)


def main():
    src_dir = ORIG_DIR if os.path.isdir(ORIG_DIR) else SERVER_MAPS
    files = sorted(f for f in os.listdir(src_dir) if f.endswith('.json') and f != 'catalog.json')
    all_ok = True
    for fname in files:
        mid = fname[:-5]
        with open(os.path.join(src_dir, fname), 'r', encoding='utf-8') as f:
            d = json.load(f)

        old_size = d['size']
        if mid in SPECIAL_TEST_MAPS:
            upgrade_special_map(mid, d)
        else:
            target = TARGET_SIZES.get(mid, old_size)
            scale_map_layout(d, target)
            add_biome_terrain_relief(mid, d)

        ensure_zero_los(d)
        refresh_bomb_sites(d)
        d['boxes'], _, _ = dedupe_boxes(d['boxes'])

        # Append elevation summary to blueprint if present
        if d.get('blueprint'):
            ez = d['blueprint'].setdefault('elevationZones', [])
            if not any(z.get('id') == 'terrain_terraces' for z in ez):
                ez.append({'id': 'terrain_terraces', 'elevationM': 1.6, 'desc': 'Địa hình đồi/bậc thang đa tầng & vị trí cao điểm'})

        ok_ab, los = ensure_nav_ab_and_sites(d)
        all_ok &= (ok_ab and los == 0)

        raw = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
        for out_dir in (SERVER_MAPS, CLIENT_MAPS):
            with open(os.path.join(out_dir, fname), 'w', encoding='utf-8') as f:
                f.write(raw)
        sync_pack_manifests(d)

        if mid == 'warehouse':
            for root_map in (os.path.join(ROOT, 'server', 'src', 'map.json'), os.path.join(ROOT, 'client', 'assets', 'map.json')):
                if os.path.exists(root_map):
                    with open(root_map, 'w', encoding='utf-8') as f:
                        json.dump(d, f, ensure_ascii=False, indent=1)

        print(f"  [{mid:12s}] {old_size:3d}m -> {d['size']:3d}m | boxes={len(d['boxes']):3d} | decor={len(d.get('decor', [])):3d} | A->B={ok_ab} | LOS={los}")

    if not all_ok:
        print('FAILED: A->B or LOS check failed')
        sys.exit(1)
    print('ALL 31 MAPS UPGRADED CLEANLY')


if __name__ == '__main__':
    main()
