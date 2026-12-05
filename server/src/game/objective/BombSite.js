'use strict';
const C = require('../../config');

function supportHeightAt(map, x, z, curY = 10) {
  if (!map || !Array.isArray(map.boxes)) return 0;
  let bestY = 0;
  const r = C.PLAYER_RADIUS - 0.08;
  for (let i = 0; i < map.boxes.length; i++) {
    const b = map.boxes[i];
    if (b.maxY <= bestY || b.maxY > curY + 0.48) continue;
    if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) {
      bestY = b.maxY;
    }
  }
  return bestY;
}

function boxBlockedXZ(x, z, boxes, pad = 1.1) {
  for (const b of boxes) {
    if (b.maxY <= 0.45 || b.minY >= 2.2) continue;
    if (b.maxX - b.minX > 40 && b.maxZ - b.minZ > 40) continue;
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) return true;
  }
  return false;
}

function snapToWalkable(tx, tz, boxes, half) {
  const lim = Math.max(8, half - 4);
  const cx = Math.max(-lim, Math.min(lim, tx));
  const cz = Math.max(-lim, Math.min(lim, tz));
  if (!boxBlockedXZ(cx, cz, boxes, 1.0)) return { x: Math.round(cx * 10) / 10, z: Math.round(cz * 10) / 10 };

  for (let r = 1.5; r <= 18; r += 1.5) {
    const steps = Math.max(8, Math.round((2 * Math.PI * r) / 2));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = Math.max(-lim, Math.min(lim, cx + Math.cos(a) * r));
      const z = Math.max(-lim, Math.min(lim, cz + Math.sin(a) * r));
      if (!boxBlockedXZ(x, z, boxes, 1.0)) return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 };
    }
  }
  return { x: Math.round(cx * 10) / 10, z: Math.round(cz * 10) / 10 };
}

function avgSpawn(pts, fallback) {
  if (!Array.isArray(pts) || pts.length === 0) return fallback;
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const p of pts) {
    const px = Array.isArray(p) ? Number(p[0]) : Number(p && p.x);
    const pz = Array.isArray(p) ? Number(p.length >= 3 ? p[2] : p[1]) : Number(p && p.z);
    if (Number.isFinite(px) && Number.isFinite(pz)) {
      sx += px;
      sz += pz;
      n++;
    }
  }
  return n > 0 ? { x: sx / n, z: sz / n } : fallback;
}

// Đồng bộ chính xác công thức deriveBombSites của client radar.js để mọi người và bot dùng chung toạ độ A/B.
function deriveBombSites(mapData, gameMap = null) {
  if (!mapData) return [{ id: 'A', x: 14, y: 0, z: 0 }, { id: 'B', x: -14, y: 0, z: 0 }];
  const boxes = gameMap && Array.isArray(gameMap.boxes)
    ? gameMap.boxes
    : (Array.isArray(mapData.boxes) ? mapData.boxes : []).map((b) => ({
      minX: b.p[0] - b.s[0] / 2, maxX: b.p[0] + b.s[0] / 2,
      minY: b.p[1] - b.s[1] / 2, maxY: b.p[1] + b.s[1] / 2,
      minZ: b.p[2] - b.s[2] / 2, maxZ: b.p[2] + b.s[2] / 2,
    }));

  const explicit = mapData.bombSites || mapData.sites;
  if (Array.isArray(explicit) && explicit.length >= 2) {
    return explicit.slice(0, 2).map((s, idx) => {
      const x = Number(s.x !== undefined ? s.x : (s.p ? s.p[0] : 0)) || 0;
      const z = Number(s.z !== undefined ? s.z : (s.p ? s.p[2] : 0)) || 0;
      const y = Number.isFinite(s.y) ? Number(s.y) : supportHeightAt({ boxes }, x, z, 0.5);
      return { id: s.id || (idx === 0 ? 'A' : 'B'), x, y, z };
    });
  }

  const size = Number(mapData.size) || 70;
  const half = size / 2;
  const spawns = mapData.spawns || {};
  const spA = avgSpawn(spawns.A && spawns.A.points, { x: 0, z: -half * 0.6 });
  const spB = avgSpawn(spawns.B && spawns.B.points, { x: 0, z: half * 0.6 });
  const mx = (spA.x + spB.x) / 2;
  const mz = (spA.z + spB.z) / 2;
  const dx = spB.x - spA.x;
  const dz = spB.z - spA.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const offset = Math.min(Math.max(half * 0.42, 11), Math.max(len * 0.34, 14), Math.max(8, half - 6));

  const siteA = snapToWalkable(mx + nx * offset, mz + nz * offset, boxes, half);
  let siteB = snapToWalkable(mx - nx * offset, mz - nz * offset, boxes, half);
  if (Math.hypot(siteA.x - siteB.x, siteA.z - siteB.z) < 8) {
    siteB = snapToWalkable(mx - nx * Math.max(12, offset * 0.9), mz - nz * Math.max(12, offset * 0.9), boxes, half);
  }
  return [
    { id: 'A', x: siteA.x, y: supportHeightAt({ boxes }, siteA.x, siteA.z, 0.5), z: siteA.z },
    { id: 'B', x: siteB.x, y: supportHeightAt({ boxes }, siteB.x, siteB.z, 0.5), z: siteB.z },
  ];
}

function findNearestSite(sites, x, y, z, radius = C.PLANT_RADIUS) {
  let best = null;
  let bestD = Infinity;
  for (const s of sites || []) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d <= radius && Math.abs((y || 0) - (s.y || 0)) <= 2.4 && d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

module.exports = { deriveBombSites, findNearestSite, supportHeightAt };
