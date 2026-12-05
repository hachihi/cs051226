'use strict';
const C = require('../config');

const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

const SOUND_RADIUS = {
  shot: 44,
  nade: 26,
  bomb: 24,
  step: 16,
  reload: 14,
};

const SOUND_AGE = {
  shot: 4500,
  nade: 3500,
  bomb: 3200,
  step: 2200,
  reload: 2500,
};

function smoked(room, a, b) {
  for (const z of room.smokes || []) {
    const dx = b[0] - a[0]; const dy = b[1] - a[1]; const dz = b[2] - a[2];
    const L2 = dx * dx + dy * dy + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((z.x - a[0]) * dx + (z.y + 1.2 - a[1]) * dy + (z.z - a[2]) * dz) / L2));
    const px = a[0] + dx * t - z.x;
    const py = a[1] + dy * t - (z.y + 1.2);
    const pz = a[2] + dz * t - z.z;
    if (px * px + py * py + pz * pz < 3.2 * 3.2) return true;
  }
  return false;
}

function canSee(room, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return true;
  if (room.map.rayBoxes(a, [dx / len, dy / len, dz / len], len) < len - 0.3) return false;
  return !smoked(room, a, b);
}

// Kiểm tra hướng vừa khuất có đủ mỏng để đạn xuyên tường chạm tới hay không (tránh bắn mù vào tường gạch dày).
function isPenetrableCover(room, a, b, pen = 0) {
  if (!(pen > 0.35)) return false;
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.2) return false;
  const maxThick = pen * 0.85;
  let totalThick = 0;
  for (const seg of room.map.rayBoxesAll(a, [dx / len, dy / len, dz / len], len)) {
    if (seg.t0 >= len) break;
    totalThick += Math.min(seg.t1, len) - seg.t0;
    if (totalThick > maxThick) return false;
  }
  return totalThick > 0 && totalThick <= maxThick;
}

class Perception {
  constructor() {
    this.sounds = [];
  }

  noteNoise(x, y, z, team, now, kind = 'shot', playerId = 0) {
    this.sounds.push({ x, y: y || 0, z, team, at: now, kind, playerId });
    if (this.sounds.length > 36) this.sounds.shift();
  }

  nearestEnemyNoise(team, x, z, now, maxAge = 4500) {
    let best = null;
    let bestScore = Infinity;
    for (let i = this.sounds.length - 1; i >= 0; i--) {
      const s = this.sounds[i];
      const ageLimit = Math.min(maxAge, SOUND_AGE[s.kind] || maxAge);
      if (now - s.at > ageLimit || s.team === team) continue;
      const maxR = SOUND_RADIUS[s.kind] || 36;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d <= maxR) {
        // Ưu tiên âm thanh mới hơn và gần hơn
        const score = d + (now - s.at) * 0.003;
        if (score < bestScore) { bestScore = score; best = s; }
      }
    }
    return best;
  }

  scan(room, p, ai, now) {
    const L = ai.L;
    const eyeY = p.y + (p.crouch ? C.CROUCH_EYE_HEIGHT : C.EYE_HEIGHT);
    const eye = [p.x, eyeY, p.z];

    let best = null;
    let bd = 1e9;
    for (const e of room.players.values()) {
      if (!e.alive || e.team === p.team) continue;
      const dx = e.x - p.x; const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 95) continue;
      const bearing = Math.atan2(-dx, -dz);
      const inView = d < 5.5 || Math.abs(angDiff(bearing, p.yaw)) < L.fov;
      if (!inView) continue;
      const targetAimY = e.y + (e.crouch ? 0.85 : 1.12);
      if (!canSee(room, eye, [e.x, targetAimY, e.z])) continue;
      if (d < bd) { bd = d; best = e; }
    }

    let enemy = null;
    if (best) {
      if (ai.target !== best.id) {
        ai.target = best.id;
        ai.seenAt = now;
        ai.aimHead = Math.random() < L.headP;
      }
      ai.lastKnown = { x: best.x, y: best.y || 0, z: best.z, at: now, crouch: !!best.crouch };
      ai.lostAt = 0;
      ai.heardOnly = false;
      enemy = best;
      if (room.squad && typeof room.squad.noteTeamContact === 'function') {
        room.squad.noteTeamContact(p.team, best.x, best.y || 0, best.z, now);
      }
    } else if (ai.target) {
      if (!ai.lostAt) ai.lostAt = now;
      if (now - ai.lostAt > L.memory) {
        ai.target = null;
        ai.lastKnown = null;
      }
    }

    // Nếu chưa thấy trực tiếp, bot cấp Khá+ lắng nghe tiếng súng, bước chân, nạp đạn hoặc tiếng lựu đạn
    if (!enemy && !ai.lastKnown && ai.level >= 3) {
      const heard = this.nearestEnemyNoise(p.team, p.x, p.z, now, 3600);
      if (heard) {
        ai.lastKnown = { x: heard.x, y: heard.y || 0, z: heard.z, at: now, heardKind: heard.kind };
        ai.lostAt = now - Math.min(1200, L.memory * 0.25);
        ai.heardOnly = true;
      }
    }

    return { eye, eyeY, enemy, enemyDist: bd };
  }
}

module.exports = { Perception, canSee, smoked, angDiff, isPenetrableCover };
