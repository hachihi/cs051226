'use strict';
// Máy chơi chung (bot) chạy trên server: NavGrid 2.5D đa tầng + Perception 2.0 + SquadCoordinator + BehaviorTree.
// Cấp độ 1..5: phản xạ, độ chuẩn, tốc độ xoay, ghi nhớ, ném lựu đạn/bom khói, tìm chỗ nấp, mua đồ & phối hợp chiến thuật.
const C = require('../config');
const { WEAPONS } = require('../combat/weapons');
const { handleShoot, startReload, switchWeapon, buy, handleThrow } = require('../combat/combat');
const { findNearestSite, supportHeightAt } = require('./objective/BombSite');
const { Perception, angDiff, canSee } = require('../ai/Perception');
const { SquadCoordinator } = require('../ai/SquadCoordinator');
const { buildTacticalTree } = require('../ai/BehaviorTree');

const RUN = 5.6;

const LEVELS = {
  1: { name: 'Dở', reaction: 950, aimErr: 0.13, turn: 2.2, speed: 0.62, burst: 14, pause: 0.22, fov: 0.72, memory: 1500, headP: 0, mode: 'rush', frag: false, smoke: false, prefire: false },
  2: { name: 'Thường', reaction: 620, aimErr: 0.07, turn: 3.2, speed: 0.78, burst: 8, pause: 0.24, fov: 0.88, memory: 3000, headP: 0.12, mode: 'strafe', frag: false, smoke: false, prefire: false },
  3: { name: 'Khá', reaction: 400, aimErr: 0.042, turn: 4.8, speed: 0.88, burst: 6, pause: 0.28, fov: 1.0, memory: 4500, headP: 0.24, mode: 'peek', frag: true, smoke: false, prefire: false },
  4: { name: 'Giỏi', reaction: 220, aimErr: 0.018, turn: 7.5, speed: 1.0, burst: 6, pause: 0.22, fov: 1.15, memory: 6500, headP: 0.48, mode: 'peek', frag: true, smoke: true, prefire: true },
  5: { name: 'Xuất sắc', reaction: 135, aimErr: 0.0085, turn: 11.5, speed: 1.0, burst: 7, pause: 0.16, fov: 1.28, memory: 8500, headP: 0.68, mode: 'peek', frag: true, smoke: true, prefire: true },
};
const LEVEL_NAMES = Object.fromEntries(Object.entries(LEVELS).map(([k, v]) => [k, v.name]));

// ------------------------------------------------------------------ lưới đường đi 2.5D đa tầng
const CELL = 0.5;
const MAX_STEP = 0.48;
const NAV_R = C.PLAYER_RADIUS + 0.08;
const navCache = new Map();
const USE_MULTILEVEL_NAV = process.env.HACHIHI_LEGACY_NAV !== '1';

class NavGrid {
  constructor(map) {
    this.map = map;
    this.half = map.size / 2;
    this.n = Math.ceil(map.size / CELL) + 1;
    const totalCells = this.n * this.n;
    const cellHeights = Array.from({ length: totalCells }, () => []);
    const margin = this.half - 0.8;

    for (let r = 0; r < this.n; r++) {
      const z = r * CELL - this.half;
      if (Math.abs(z) > margin) continue;
      for (let c = 0; c < this.n; c++) {
        const x = c * CELL - this.half;
        if (Math.abs(x) <= margin) cellHeights[r * this.n + c].push(0);
      }
    }

    if (USE_MULTILEVEL_NAV) {
      for (const b of map.boxes) {
        if (b.maxY <= 0.02 || b.maxY > 26) continue;
        const c0 = Math.max(0, this.cx(b.minX - 0.03));
        const c1 = Math.min(this.n - 1, this.cx(b.maxX + 0.03));
        const r0 = Math.max(0, this.cx(b.minZ - 0.03));
        const r1 = Math.min(this.n - 1, this.cx(b.maxZ + 0.03));
        for (let r = r0; r <= r1; r++) {
          const z = this.wx(r);
          if (Math.abs(z) > margin || z < b.minZ - 0.03 || z > b.maxZ + 0.03) continue;
          for (let c = c0; c <= c1; c++) {
            const x = this.wx(c);
            if (Math.abs(x) > margin || x < b.minX - 0.03 || x > b.maxX + 0.03) continue;
            const arr = cellHeights[r * this.n + c];
            let dup = false;
            for (let i = 0; i < arr.length; i++) {
              if (Math.abs(arr[i] - b.maxY) < 0.15) {
                if (b.maxY > arr[i]) arr[i] = b.maxY;
                dup = true;
                break;
              }
            }
            if (!dup) arr.push(b.maxY);
          }
        }
      }
    }

    const B = 4;
    const bn = Math.ceil(map.size / B) + 2;
    const buckets = Array.from({ length: bn * bn }, () => []);
    const bIdx = (v) => Math.max(0, Math.min(bn - 1, Math.floor((v + this.half) / B)));
    for (const b of map.boxes) {
      const x0 = bIdx(b.minX - NAV_R); const x1 = bIdx(b.maxX + NAV_R);
      const z0 = bIdx(b.minZ - NAV_R); const z1 = bIdx(b.maxZ + NAV_R);
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) buckets[bz * bn + bx].push(b);
      }
    }

    const head = new Int32Array(totalCells).fill(-1);
    const count = new Uint8Array(totalCells);
    const nodeYList = [];
    const nodeCellList = [];
    const stepClear = USE_MULTILEVEL_NAV ? MAX_STEP : 0.1;

    for (let cell = 0; cell < totalCells; cell++) {
      const cands = cellHeights[cell];
      if (!cands.length) continue;
      const c = cell % this.n;
      const r = (cell - c) / this.n;
      const x = this.wx(c);
      const z = this.wx(r);
      const near = buckets[bIdx(z) * bn + bIdx(x)];
      const valid = [];
      for (let i = 0; i < cands.length; i++) {
        const y = cands[i];
        let blocked = false;
        for (let k = 0; k < near.length; k++) {
          const b = near[k];
          if (x > b.minX - NAV_R && x < b.maxX + NAV_R && z > b.minZ - NAV_R && z < b.maxZ + NAV_R) {
            if (y + stepClear < b.maxY && y + C.PLAYER_HEIGHT > b.minY) {
              blocked = true;
              break;
            }
          }
        }
        if (!blocked) valid.push(y);
      }
      if (valid.length) {
        valid.sort((a, b) => a - b);
        head[cell] = nodeYList.length;
        count[cell] = valid.length;
        for (let i = 0; i < valid.length; i++) {
          nodeYList.push(valid[i]);
          nodeCellList.push(cell);
        }
      }
    }

    this.head = head;
    this.count = count;
    this.nodeY = new Float32Array(nodeYList);
    this.nodeCell = new Int32Array(nodeCellList);
    this.numNodes = nodeYList.length;
  }

  cx(v) { return Math.round((v + this.half) / CELL); }
  wx(c) { return c * CELL - this.half; }

  nodeAt(c, r, y = 0, maxDy = 1e9) {
    if (c < 0 || r < 0 || c >= this.n || r >= this.n) return -1;
    const cell = r * this.n + c;
    const h = this.head[cell];
    if (h < 0) return -1;
    const cnt = this.count[cell];
    let best = -1;
    let bestD = maxDy;
    for (let i = 0; i < cnt; i++) {
      const dy = Math.abs(this.nodeY[h + i] - y);
      if (dy <= bestD) { bestD = dy; best = h + i; }
    }
    return best;
  }

  freeAt(x, z, y = 0, maxDy = 0.8) {
    return this.nodeAt(this.cx(x), this.cx(z), y, maxDy) !== -1;
  }

  nearestNode(x, z, y = 0, matchHeight = true) {
    const c0 = this.cx(x); const r0 = this.cx(z);
    if (matchHeight) {
      const id0 = this.nodeAt(c0, r0, y, 0.8);
      if (id0 !== -1) return id0;
    } else {
      const id0 = this.nodeAt(c0, r0, y);
      if (id0 !== -1) return id0;
    }
    for (let d = 1; d < 40; d++) {
      for (let dr = -d; dr <= d; dr++) {
        for (let dc = -d; dc <= d; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
          const id = this.nodeAt(c0 + dc, r0 + dr, y, matchHeight ? 1.0 : 1e9);
          if (id !== -1) return id;
        }
      }
    }
    if (matchHeight) return this.nearestNode(x, z, y, false);
    return -1;
  }

  clear3D(a, b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.01) return Math.abs(b.y - a.y) <= MAX_STEP;
    const steps = Math.ceil(len / 0.2);
    let prevY = a.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const expY = a.y + (b.y - a.y) * t;
      const gx = (x + this.half) / CELL;
      const gz = (z + this.half) / CELL;
      const c0 = Math.floor(gx + 0.05);
      const c1 = Math.ceil(gx - 0.05);
      const r0 = Math.floor(gz + 0.05);
      const r1 = Math.ceil(gz - 0.05);
      let stepY = null;
      for (let rr = r0; rr <= r1; rr++) {
        for (let cc = c0; cc <= c1; cc++) {
          const id = this.nodeAt(cc, rr, expY, 0.28);
          if (id === -1) return false;
          stepY = this.nodeY[id];
        }
      }
      if (stepY === null || Math.abs(stepY - prevY) > MAX_STEP) return false;
      prevY = stepY;
    }
    return true;
  }

  path(sx, sz, gx, gz, sy = 0, gy = null) {
    const start = this.nearestNode(sx, sz, sy, true);
    const goal = this.nearestNode(gx, gz, gy === null ? 0 : gy, gy !== null);
    if (start === -1 || goal === -1) return null;
    if (start === goal) {
      const gCell = this.nodeCell[goal];
      const gc = gCell % this.n;
      return [{ x: this.wx(gc), y: this.nodeY[goal], z: this.wx((gCell - gc) / this.n) }];
    }
    const N = this.numNodes;
    const n = this.n;
    const gS = new Float32Array(N).fill(1e9);
    const from = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = [[0, start]];
    gS[start] = 0;
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1; const r = l + 1; if (l >= heap.length) break; if (r < heap.length && heap[r][0] < heap[l][0]) l = r; if (heap[i][0] <= heap[l][0]) break; [heap[i], heap[l]] = [heap[l], heap[i]]; i = l; } } return top; };
    const gCell = this.nodeCell[goal];
    const gc = gCell % n; const gr = (gCell - gc) / n;
    let expanded = 0;
    while (heap.length && expanded < 80000) {
      const [, cur] = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      expanded++;
      if (cur === goal) break;
      const cell = this.nodeCell[cur];
      const cc = cell % n; const cr = (cell - cc) / n;
      const cy = this.nodeY[cur];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = cc + dc; const nr = cr + dr;
          if (nc < 0 || nr < 0 || nc >= n || nr >= n) continue;
          const nCell = nr * n + nc;
          const h = this.head[nCell];
          if (h < 0) continue;
          const cnt = this.count[nCell];
          for (let k = 0; k < cnt; k++) {
            const ni = h + k;
            if (closed[ni]) continue;
            const ny = this.nodeY[ni];
            if (Math.abs(ny - cy) > MAX_STEP) continue;
            if (dr && dc) {
              const midY = (cy + ny) * 0.5;
              if (this.nodeAt(cc + dc, cr, midY, MAX_STEP) === -1 || this.nodeAt(cc, cr + dr, midY, MAX_STEP) === -1) continue;
            }
            const ng = gS[cur] + (dr && dc ? 1.414 : 1) + Math.abs(ny - cy) * 0.25;
            if (ng < gS[ni]) {
              gS[ni] = ng; from[ni] = cur;
              const hCost = Math.max(Math.abs(nc - gc), Math.abs(nr - gr)) + 0.414 * Math.min(Math.abs(nc - gc), Math.abs(nr - gr));
              push([ng + hCost, ni]);
            }
          }
        }
      }
    }
    if (from[goal] === -1) return null;
    const raw = [];
    for (let i = goal; i !== -1; i = from[i]) {
      const cell = this.nodeCell[i];
      const c = cell % n;
      raw.push({ x: this.wx(c), y: this.nodeY[i], z: this.wx((cell - c) / n) });
    }
    raw.reverse();
    const out = [];
    let i = 0;
    while (i < raw.length - 1) {
      let j = raw.length - 1;
      while (j > i + 1 && !this.clear3D(raw[i], raw[j])) j--;
      out.push(raw[j]);
      i = j;
    }
    return out.length ? out : [raw[raw.length - 1]];
  }

  randomFree() {
    if (this.numNodes > 0) {
      const idx = Math.floor(Math.random() * this.numNodes);
      const cell = this.nodeCell[idx];
      const c = cell % this.n;
      return { x: this.wx(c), y: this.nodeY[idx], z: this.wx((cell - c) / this.n) };
    }
    return { x: 0, y: 0, z: 0 };
  }
}

function navFor(map) {
  if (!navCache.has(map.id)) navCache.set(map.id, new NavGrid(map));
  return navCache.get(map.id);
}

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;

function throwPitch(dist) {
  const g = 18; const sp = C.GRENADE_SPEED;
  let best = 0.35; let bestErr = 1e9;
  for (let p = 0.05; p < 1.2; p += 0.02) {
    const vx = Math.cos(p) * sp; const vy = Math.sin(p) * sp + 3;
    const h0 = 1.5;
    const t = (vy + Math.sqrt(vy * vy + 2 * g * h0)) / g;
    const err = Math.abs(vx * t - dist);
    if (err < bestErr) { bestErr = err; best = p; }
  }
  return best;
}

class BotAI {
  constructor(player, level) {
    this.p = player;
    this.level = level;
    this.L = LEVELS[level] || LEVELS[2];
    this.reset();
  }

  reset() {
    this.target = null; this.seenAt = 0; this.lostAt = 0; this.lastKnown = null; this.heardOnly = false;
    this.path = null; this.pathIdx = 0; this.goal = null; this.repathAt = 0; this.waitUntil = 0;
    this.noise = [0, 0]; this.noiseAt = 0; this.aimHead = false;
    this.burstLeft = this.L.burst; this.pauseUntil = 0; this.strafeDir = 1; this.strafeAt = 0;
    this.stuckAt = 0; this.stuckX = 0; this.stuckZ = 0;
    this.boughtRound = -1; this.nextNade = 0; this.nextSmoke = 0; this.lastThink = 0;
    this.hitAt = 0; this.nextRetreat = 0;
  }

  onHit(attacker, now) {
    if (!attacker || attacker.team === this.p.team) return;
    this.hitAt = now;
    if (!this.target) {
      this.target = attacker.id;
      this.seenAt = now - this.L.reaction * 0.5;
      this.lostAt = now;
      this.heardOnly = false;
      this.lastKnown = { x: attacker.x, y: attacker.y || 0, z: attacker.z, at: now };
    }
  }
}

// Hệ số thích nghi độ khó (nếu phòng bật adaptiveBots)
function adaptiveProfile(room, p) {
  const base = p.ai.L;
  if (!room.settings || !room.settings.adaptiveBots || !room.match || !p.team) return base;
  const sc = room.match.score || { A: 0, B: 0 };
  const diff = sc[p.team] - sc[p.team === 'A' ? 'B' : 'A'];
  if (diff === 0) return base;
  // Đội bot đang thua nhiều -> phản xạ nhanh hơn một chút; thắng quá áp đảo -> nhả nhẹ
  const factor = Math.max(0.82, Math.min(1.22, 1 + diff * 0.06));
  return {
    ...base,
    reaction: Math.round(base.reaction * factor),
    aimErr: base.aimErr * factor,
  };
}

function botBuy(room, p, now) {
  if (!room.settings.economy) return;
  const lv = p.ai.level;
  const tryBuy = (id) => buy(room, p, id, now) === null;
  const pick = (ids) => ids.find((id) => WEAPONS[id] && p.money >= WEAPONS[id].price && !p.owned.includes(id));
  const hasPrimary = p.owned.some((id) => WEAPONS[id] && WEAPONS[id].cat === 'primary');
  if (lv === 1) {
    const w = pick(Math.random() < 0.5 ? ['deagle', 'smg'] : ['shotgun', 'deagle']);
    if (w && Math.random() < 0.7) tryBuy(w);
  } else if (lv === 2) {
    if (!hasPrimary) { const w = pick(['ak', 'shotgun', 'smg']); if (w) tryBuy(w); }
    else if (p.money >= 650 && Math.random() < 0.5) tryBuy('deagle');
  } else {
    const prefs = lv === 3
      ? ['ak', 'rifle', 'smg']
      : lv === 4
        ? (Math.random() < 0.16 ? ['sniper', 'ak', 'rifle', 'smg'] : ['ak', 'rifle', 'smg'])
        : (Math.random() < 0.14 ? ['sniper', 'ak', 'rifle', 'lmg', 'smg'] : ['ak', 'rifle', 'smg']);
    if (!hasPrimary) { const w = pick(prefs); if (w) tryBuy(w); }
    if (p.money >= 650 && p.armor < 100) tryBuy('armor');
    if (p.team === 'B' && !p.hasKit && p.money >= 400) tryBuy('kit');
    if (lv >= 3 && p.money >= 300 && p.nades.frag < 1) tryBuy('frag');
    if (lv >= 4 && p.money >= 300 && p.nades.smoke < 1) tryBuy('smoke');
    if (p.money >= 650 && !p.owned.includes('deagle') && lv >= 4) tryBuy('deagle');
  }
  p.ai.boughtRound = room.match.round;
}

function moveTo(room, p, tx, tz, speed, dt) {
  const dx = tx - p.x; const dz = tz - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01) { p.speed = 0; return; }
  const step = Math.min(d, speed * dt);
  const ux = dx / d; const uz = dz / d;
  const nx = p.x + ux * step; const nz = p.z + uz * step;
  const map = room.map;
  if (map.doorBoxes && map.doorBoxes.length && typeof room.toggleMapDoor === 'function') {
    const doorHit = map.rayDoor([p.x, p.y + 1.0, p.z], [ux, 0, uz], 1.35);
    if (doorHit && !map.doorStates[doorHit.id] && !map.doorBroken[doorHit.id]) {
      room.toggleMapDoor(p, doorHit.id);
    }
  }
  let moved = false;
  let curY = p.y;
  const yx = supportHeightAt(map, nx, p.z, curY);
  if (!map.insideWall(nx, yx, p.z)) {
    p.x = nx;
    if (yx >= curY - 0.50) curY = yx;
    moved = true;
  }
  const yz = supportHeightAt(map, p.x, nz, curY);
  if (!map.insideWall(p.x, yz, nz)) {
    p.z = nz;
    if (yz >= curY - 0.50) curY = yz;
    moved = true;
  }
  const ground = supportHeightAt(map, p.x, p.z, curY);
  if (curY - ground <= 0.50) {
    p.y = ground;
    p.vy = 0;
    p.airborne = false;
  } else {
    p.vy = (p.vy || 0) - 22 * dt;
    p.y = Math.max(ground, curY + p.vy * dt);
    p.airborne = p.y > ground + 0.08;
    if (!p.airborne) p.vy = 0;
  }
  p.speed = moved ? speed : 0;
}

const fallbackPerception = new Perception();
const fallbackSquad = new SquadCoordinator();

const tacticalTree = buildTacticalTree({
  startReload,
  switchWeapon,
  findSiteNear: findNearestSite,
  retreatTick(room, p, nav, enemy, now, dt) {
    const ai = p.ai;
    const dx = p.x - enemy.x; const dz = p.z - enemy.z;
    const d = Math.hypot(dx, dz) || 1;
    // Tìm điểm lùi hoặc tạt ngang có vật cản che khuất tầm nhìn địch
    const candidates = [
      [dx / d, dz / d],
      [-dz / d, dx / d],
      [dz / d, -dx / d],
    ];
    let targetX = p.x + (dx / d) * 3.5;
    let targetZ = p.z + (dz / d) * 3.5;
    const enemyEye = [enemy.x, (enemy.y || 0) + 1.5, enemy.z];
    for (const [ux, uz] of candidates) {
      const cx = p.x + ux * 3.8;
      const cz = p.z + uz * 3.8;
      if (!nav.freeAt(cx, cz, p.y, 0.9)) continue;
      if (!canSee(room, enemyEye, [cx, p.y + 1.1, cz])) {
        targetX = cx; targetZ = cz;
        break;
      }
    }
    const want = Math.atan2(-(targetX - p.x), -(targetZ - p.z));
    p.yaw += Math.max(-ai.L.turn * dt, Math.min(ai.L.turn * dt, angDiff(want, p.yaw)));
    moveTo(room, p, targetX, targetZ, RUN * ai.L.speed, dt);
    if (p.hp < 32 && Math.hypot(targetX - p.x, targetZ - p.z) < 0.8) ai.nextRetreat = now + 2200;
  },
  combatTick(room, p, eyeY, enemy, bd, now, dt) {
    const ai = p.ai;
    const L = adaptiveProfile(room, p);
    const w = WEAPONS[p.weapon];
    const tx = enemy ? enemy.x : ai.lastKnown.x;
    const tz = enemy ? enemy.z : ai.lastKnown.z;
    const ty = enemy ? enemy.y : (ai.lastKnown.y || 0);
    const crouching = enemy ? !!enemy.crouch : !!(ai.lastKnown && ai.lastKnown.crouch);
    const dx = tx - p.x; const dz = tz - p.z;
    const hd = Math.hypot(dx, dz);
    const aimY = ty + (crouching ? (ai.aimHead ? 1.14 : 0.82) : (ai.aimHead ? 1.58 : 1.08));
    const wantYaw = Math.atan2(-dx, -dz);
    const wantPitch = Math.atan2(aimY - eyeY, Math.max(hd, 0.1));
    if (now > ai.noiseAt) {
      const vScale = ai.aimHead && ai.level >= 4 ? 0.3 : 0.55;
      ai.noise = [gauss() * L.aimErr, gauss() * L.aimErr * vScale];
      ai.noiseAt = now + (ai.level >= 4 ? 180 : 280);
    }
    const tyD = Math.max(-L.turn * dt, Math.min(L.turn * dt, angDiff(wantYaw + ai.noise[0], p.yaw)));
    const tpD = Math.max(-L.turn * dt, Math.min(L.turn * dt, wantPitch + ai.noise[1] - p.pitch));
    p.yaw += tyD; p.pitch += tpD;
    const err = Math.abs(angDiff(wantYaw, p.yaw)) + Math.abs(wantPitch - p.pitch);
    const ready = now - ai.seenAt >= L.reaction;

    const wantShoot = ready && err < 0.055 + L.aimErr * 1.6 && (enemy || (L.prefire && w.pen >= 0.5));
    const sp = RUN * L.speed;
    if (L.mode === 'rush') {
      if (enemy) moveTo(room, p, enemy.x, enemy.z, sp, dt);
    } else if (L.mode === 'strafe') {
      if (now > ai.strafeAt) { ai.strafeDir = Math.random() < 0.5 ? -1 : 1; ai.strafeAt = now + 500 + Math.random() * 900; }
      const rx = Math.cos(p.yaw); const rz = -Math.sin(p.yaw);
      const sv = 0.6 * sp * ai.strafeDir;
      moveTo(room, p, p.x + rx * sv, p.z + rz * sv, Math.abs(sv), dt);
    } else {
      // Peek & counter-strafe: đứng vững khi xả loạt đạn chuẩn xác (đặc biệt với Sniper / Khá+), di chuyển giữa các loạt
      const firingNow = wantShoot && now >= ai.pauseUntil;
      const shouldStop = w.scope ? (ready && !!enemy) : (firingNow && ai.level >= 4);
      if (!shouldStop) {
        if (now > ai.strafeAt) { ai.strafeDir = Math.random() < 0.5 ? -1 : 1; ai.strafeAt = now + 450 + Math.random() * 800; }
        const rx = Math.cos(p.yaw); const rz = -Math.sin(p.yaw);
        const sv = 0.45 * sp * ai.strafeDir;
        moveTo(room, p, p.x + rx * sv, p.z + rz * sv, Math.abs(sv), dt);
      } else {
        p.speed = 0;
      }
    }

    if (wantShoot && now >= ai.pauseUntil) {
      handleShoot(room, p, now);
      ai.burstLeft--;
      if (ai.burstLeft <= 0) {
        ai.pauseUntil = now + L.pause * 1000 * (0.65 + Math.random() * 0.65);
        ai.burstLeft = Math.max(3, Math.round(L.burst * (0.75 + Math.random() * 0.5)));
      }
    }

    if (L.frag && p.nades.frag > 0 && now > ai.nextNade && enemy && bd > 7.5 && bd < 15 && Math.random() < 0.015) {
      const keepYaw = p.yaw; const keepPitch = p.pitch;
      p.pitch = throwPitch(bd);
      handleThrow(room, p, 'frag', now);
      p.yaw = keepYaw; p.pitch = keepPitch;
      ai.nextNade = now + 9000;
    } else if (L.smoke && p.nades.smoke > 0 && now > ai.nextSmoke && ai.lastKnown && !enemy && Math.random() < 0.012) {
      const dLk = Math.hypot(ai.lastKnown.x - p.x, ai.lastKnown.z - p.z);
      if (dLk > 8 && dLk < 18) {
        const keepYaw = p.yaw; const keepPitch = p.pitch;
        p.yaw = Math.atan2(-(ai.lastKnown.x - p.x), -(ai.lastKnown.z - p.z));
        p.pitch = throwPitch(dLk);
        handleThrow(room, p, 'smoke', now);
        p.yaw = keepYaw; p.pitch = keepPitch;
        ai.nextSmoke = now + 12000;
      }
    }
  },
  navigateTick(room, p, nav, squad, now, dt) {
    const ai = p.ai; const L = ai.L;
    if (now < ai.waitUntil) { p.pitch *= 0.9; return; }
    const hunting = ai.lastKnown && ai.lostAt && now - ai.lostAt < L.memory;
    const tac = !hunting ? squad.objectiveFor(room, p, room.objective, now) : null;
    const urgentTac = tac && (tac.kind === 'retake_defuse' || tac.kind === 'guard_planted' || tac.kind === 'recover_bomb');
    if (hunting) {
      if (!ai.goal || Math.hypot(ai.goal.x - ai.lastKnown.x, ai.goal.z - ai.lastKnown.z) > 2) {
        ai.goal = { ...ai.lastKnown };
        ai.path = null;
      }
    } else if (tac && ((!ai.goal || Math.hypot(ai.goal.x - p.x, ai.goal.z - p.z) < 1.2) || (urgentTac && Math.hypot(ai.goal.x - tac.x, ai.goal.z - tac.z) > 3.2))) {
      if (Math.hypot(tac.x - p.x, tac.z - p.z) > 1.8) {
        ai.goal = { x: tac.x, y: tac.y || 0, z: tac.z };
        ai.path = null;
      } else if (tac.kind === 'hold_site' || tac.kind === 'guard_planted' || tac.kind === 'camp_dropped') {
        ai.waitUntil = now + 700;
        return;
      }
    } else if (!ai.goal || Math.hypot(ai.goal.x - p.x, ai.goal.z - p.z) < 1.2) {
      if (ai.goal && Math.random() < 0.35 && L.mode !== 'rush') ai.waitUntil = now + 500 + Math.random() * 1400;
      const enemyTeam = p.team === 'A' ? 'B' : 'A';
      if (L.mode !== 'rush' && Math.random() < 0.55) {
        const sp = room.map.data.spawns[enemyTeam].points;
        const q = sp[Math.floor(Math.random() * sp.length)];
        const qy = q.length >= 3 ? q[1] : 0;
        const qz = q.length >= 3 ? q[2] : q[1];
        ai.goal = { x: q[0] + (Math.random() - 0.5) * 8, y: qy, z: qz + (Math.random() - 0.5) * 8 };
      } else ai.goal = nav.randomFree();
      ai.path = null;
    }

    if (ai.goal && (!ai.path || now > ai.repathAt)) {
      ai.path = nav.path(p.x, p.z, ai.goal.x, ai.goal.z, p.y, ai.goal.y !== undefined ? ai.goal.y : null);
      ai.pathIdx = 0; ai.repathAt = now + 2600;
      if (!ai.path) { ai.goal = null; return; }
    }
    if (ai.path && ai.pathIdx < ai.path.length) {
      const wp = ai.path[ai.pathIdx];
      const tol = ai.pathIdx < ai.path.length - 1 ? 0.42 : 0.7;
      if (Math.hypot(wp.x - p.x, wp.z - p.z) < tol && Math.abs((wp.y || 0) - p.y) < 0.65) { ai.pathIdx++; return; }
      const want = Math.atan2(-(wp.x - p.x), -(wp.z - p.z));
      const dy = Math.max(-L.turn * dt, Math.min(L.turn * dt, angDiff(want, p.yaw)));
      p.yaw += dy; p.pitch *= 0.9;
      moveTo(room, p, wp.x, wp.z, RUN * L.speed, dt);

      // Bot cấp Giỏi+ chủ động ném bom khói che góc bắn khi đang tiến vào điểm đặt bom
      if (L.smoke && p.nades.smoke > 0 && now > ai.nextSmoke && tac && tac.kind === 'attack_site') {
        const dSite = Math.hypot(tac.x - p.x, tac.z - p.z);
        if (dSite > 8 && dSite < 16 && Math.random() < 0.015) {
          const keepYaw = p.yaw; const keepPitch = p.pitch;
          p.yaw = Math.atan2(-(tac.x - p.x), -(tac.z - p.z));
          p.pitch = throwPitch(dSite);
          handleThrow(room, p, 'smoke', now);
          p.yaw = keepYaw; p.pitch = keepPitch;
          ai.nextSmoke = now + 15000;
        }
      }

      if (now > ai.stuckAt) {
        if (Math.hypot(p.x - ai.stuckX, p.z - ai.stuckZ) < 0.3) { ai.goal = null; ai.path = null; }
        ai.stuckAt = now + 1000; ai.stuckX = p.x; ai.stuckZ = p.z;
      }
    } else if (ai.path) { ai.goal = null; ai.path = null; }
  },
});

function think(room, p, now, dt) {
  const ai = p.ai;
  const perception = room.perception || fallbackPerception;
  const squad = room.squad || fallbackSquad;
  const nav = navFor(room.map);
  p.speed = 0;

  const { eye, eyeY, enemy, enemyDist } = perception.scan(room, p, ai, now);
  tacticalTree.tick({ room, p, ai, nav, squad, eye, eyeY, enemy, enemyDist, now, dt });
}

function updateBots(room, now) {
  for (const p of room.players.values()) {
    if (!p.ai || !p.alive) continue;
    const m = room.match;
    if ((m.phase === 'freeze' || room.settings && (room.settings.mode === 'tdm' || room.settings.mode === 'gungame')) && p.ai.boughtRound !== m.round && room.settings.mode !== 'gungame') {
      botBuy(room, p, now);
    }
    if (m.phase !== 'live') continue;
    const dt = Math.min(0.1, p.ai.lastThink ? (now - p.ai.lastThink) / 1000 : C.TICK_MS / 1000);
    p.ai.lastThink = now;
    think(room, p, now, dt);
  }
}

const FAKE_WS = () => ({ readyState: 1, bufferedAmount: 0, send() {}, close() {}, terminate() {} });

module.exports = { LEVELS, LEVEL_NAMES, BotAI, updateBots, navFor, FAKE_WS, botBuy };
