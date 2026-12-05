'use strict';

// Logic thang leo phía server (đồng bộ với client/src/game/ladder.js).
const LADDER_CLIMB_SPEED = 3.4;
const LADDER_STOP_TOL = 0.78;
const LADDER_PLAYER_RADIUS = 0.36;

function pointInBox3(x, y, z, box, padXZ = 0, padY = 0) {
  if (!box) return false;
  return (
    x >= box.minX - padXZ && x <= box.maxX + padXZ &&
    z >= box.minZ - padXZ && z <= box.maxZ + padXZ &&
    y >= box.minY - padY && y <= box.maxY + padY
  );
}

function getLadderById(mapData, id) {
  if (!mapData || !Array.isArray(mapData.ladders) || !id) return null;
  return mapData.ladders.find((l) => l.id === id) || null;
}

function findAttachCandidate(mapData, x, y, z, maxDist = 2.8) {
  const ladders = mapData && Array.isArray(mapData.ladders) ? mapData.ladders : [];
  let best = null;
  let bestScore = Infinity;

  for (const ladder of ladders) {
    if (ladder.footBox && pointInBox3(x, y, z, ladder.footBox, 0.35, 0.45)) {
      const cx = (ladder.footBox.minX + ladder.footBox.maxX) * 0.5;
      const cz = (ladder.footBox.minZ + ladder.footBox.maxZ) * 0.5;
      const d = Math.hypot(x - cx, z - cz);
      if (d <= maxDist && d < bestScore) {
        bestScore = d;
        best = {
          ladder,
          attachY: ladder.minY,
          fromStop: null,
          mode: 'up',
        };
      }
    }

    for (const stop of ladder.stops || []) {
      const box = stop.attachBox || stop.landingBox;
      if (!box) continue;
      if (pointInBox3(x, y, z, box, 0.3, 0.55)) {
        const cx = (box.minX + box.maxX) * 0.5;
        const cz = (box.minZ + box.maxZ) * 0.5;
        const d = Math.hypot(x - cx, z - cz);
        if (d <= maxDist && d < bestScore) {
          bestScore = d;
          const attachY = Math.min(ladder.maxY, Math.max(ladder.minY, stop.stopY));
          best = {
            ladder,
            attachY,
            fromStop: stop,
            mode: stop.stopY >= ladder.maxY - 0.15 ? 'down' : 'climb',
          };
        }
      }
    }

    if (y >= ladder.minY - 0.35 && y <= ladder.maxY + 0.55) {
      const dShaft = Math.hypot(x - ladder.climbX, z - ladder.climbZ);
      const vx = ladder.visual ? ladder.visual.x : ladder.climbX;
      const vz = ladder.visual ? ladder.visual.z : ladder.climbZ;
      const dVis = Math.hypot(x - vx, z - vz);
      const d = Math.min(dShaft, dVis);
      if (d <= 1.25 && d < bestScore) {
        bestScore = d;
        const clampedY = Math.min(ladder.maxY, Math.max(ladder.minY, y));
        const nearGround = clampedY <= ladder.minY + 0.55;
        const nearStop = nearGround ? null : findStepOutStop(ladder, clampedY, 0.7);
        const attachY = nearGround ? ladder.minY : (nearStop ? nearStop.stopY : clampedY);
        best = {
          ladder,
          attachY,
          fromStop: nearStop,
          mode: nearGround ? 'up' : (attachY >= ladder.maxY - 0.15 ? 'down' : 'climb'),
        };
      }
    }
  }

  return best;
}

function findStepOutStop(ladder, y, tol = LADDER_STOP_TOL) {
  if (!ladder || !Array.isArray(ladder.stops)) return null;
  let best = null;
  let bestDy = Infinity;
  for (const stop of ladder.stops) {
    const dy = Math.abs(y - stop.stopY);
    if (dy <= tol && dy < bestDy) {
      bestDy = dy;
      best = stop;
    }
  }
  return best;
}

function findDropStopBelow(ladder, y, maxDrop = 3.65) {
  if (!ladder || !Array.isArray(ladder.stops)) return null;
  let best = null;
  let bestY = -Infinity;
  for (const stop of ladder.stops) {
    if (stop.stopY <= y + 0.15 && y - stop.stopY <= maxDrop && stop.stopY > bestY) {
      bestY = stop.stopY;
      best = stop;
    }
  }
  return best;
}

function isLandingOccupied(stop, selfId, playersIterable, radius = LADDER_PLAYER_RADIUS) {
  if (!stop || !stop.landingBox || !playersIterable) return false;
  const b = stop.landingBox;
  for (const p of playersIterable) {
    if (!p || !p.alive || p.id === selfId) continue;
    if (p.ladderId) continue;
    if (p.y + 1.65 <= b.minY || p.y >= b.maxY) continue;
    if (
      p.x + radius > b.minX && p.x - radius < b.maxX &&
      p.z + radius > b.minZ && p.z - radius < b.maxZ
    ) {
      return true;
    }
  }
  return false;
}

module.exports = {
  LADDER_CLIMB_SPEED,
  LADDER_STOP_TOL,
  LADDER_PLAYER_RADIUS,
  pointInBox3,
  getLadderById,
  findAttachCandidate,
  findStepOutStop,
  findDropStopBelow,
  isLandingOccupied,
};
