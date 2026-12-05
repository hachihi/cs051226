'use strict';
const C = require('../config');
const { WEAPONS, GEAR, computeSpread } = require('./weapons');
const { traceRayPen, dirFromAngles, applySpread } = require('./hitscan');
const { throwGrenade } = require('../game/grenades');
const { audit } = require('../security/audit');

// Vũ khí giả cho bảng hạ gục khi chết do lựu đạn.
const FRAG_WEAPON = { id: 'frag', name: 'LỰU ĐẠN', reward: 300 };
const GUNGAME_LADDER = ['pistol', 'deagle', 'smg', 'shotgun', 'autoshotgun', 'rifle', 'ak', 'lmg', 'sniper', 'knife'];

const r2 = (v) => Math.round(v * 100) / 100;

function startReload(room, p, now) {
  const w = WEAPONS[p.weapon];
  if (!w || w.cat === 'melee') return false;
  const a = p.ammo[w.id];
  if (!p.alive || p.reloadEnd || a.mag >= w.mag || a.reserve <= 0) return false;
  p.reloadEnd = now + w.reloadMs;
  p.scoped = false;
  if (room.perception) room.perception.noteNoise(p.x, p.y, p.z, p.team, now, 'reload', p.id);
  room.sendSelf(p);
  return true;
}

function finishReload(room, p) {
  const w = WEAPONS[p.weapon];
  const a = p.ammo[w.id];
  const take = Math.min(w.mag - a.mag, a.reserve);
  a.mag += take;
  a.reserve -= take;
  p.reloadEnd = 0;
  room.sendSelf(p);
}

function switchWeapon(room, p, id, now) {
  if (!p.alive || !WEAPONS[id] || id === p.weapon || !p.owned.includes(id)) return;
  p.weapon = id;
  p.scoped = false;
  p.reloadEnd = 0;
  p.nextShot = now + 250;
  p.spray = 0;
  room.sendSelf(p);
}

function die(room, killer, victim, w, head, now) {
  victim.alive = false;
  victim.hp = 0;
  victim.reloadEnd = 0;
  victim.deaths++;

  let assisterId = 0;
  let bestDmg = 0;
  if (victim.damageContrib) {
    for (const [aid, rec] of victim.damageContrib.entries()) {
      if (aid === killer.id || now - rec.at > 8000) continue;
      if (rec.dmg >= 25 && rec.dmg > bestDmg) {
        bestDmg = rec.dmg;
        assisterId = aid;
      }
    }
    victim.damageContrib.clear();
  }
  if (assisterId) {
    const assister = room.players.get(assisterId);
    if (assister) assister.assists = (assister.assists || 0) + 1;
  }

  if (killer !== victim) {
    killer.kills++;
    if (room.settings.economy) killer.addMoney(w.reward || 300);
  }
  if (room.objective) room.objective.dropBomb(victim, now, false);
  room.broadcast({ t: 'kill', k: killer.id, v: victim.id, a: assisterId, w: w.id, head: head ? 1 : 0 });
  room.sendSelf(victim);
  room.sendInfo();

  if (room.match && typeof room.match.onModeKill === 'function') {
    room.match.onModeKill(killer, victim, w, now);
  } else {
    room.match.checkElimination(now);
  }
}

function applyDamage(room, shooter, victim, dmg, head, w, now) {
  if (!victim.alive) return;
  if (victim.spawnProtectUntil && now < victim.spawnProtectUntil) return;
  if (victim.armor > 0) {
    const absorbed = Math.min(victim.armor, Math.round(dmg * 0.5));
    victim.armor -= absorbed;
    dmg -= absorbed;
  }
  victim.hp = Math.max(0, victim.hp - dmg);
  if (shooter && shooter !== victim && shooter.team !== victim.team && victim.damageContrib) {
    const prev = victim.damageContrib.get(shooter.id);
    victim.damageContrib.set(shooter.id, { dmg: (prev ? prev.dmg : 0) + dmg, at: now });
  }
  if (victim.ai && victim.hp > 0) victim.ai.onHit(shooter, now);
  const killed = victim.hp <= 0;
  shooter.send({ t: 'hit', v: victim.id, dmg, head: head ? 1 : 0, kill: killed ? 1 : 0 });
  if (!killed) room.broadcast({ t: 'flinch', v: victim.id, k: shooter.id, head: head ? 1 : 0 });
  victim.send({ t: 'hurt', from: shooter.id, hp: victim.hp, fx: r2(shooter.x), fz: r2(shooter.z) });
  if (killed) die(room, shooter, victim, w, head, now);
  else room.sendSelf(victim);
}

function rewindMs(shooter) {
  const ms = shooter.rtt / 2 + C.INTERP_DELAY_MS;
  return Math.max(0, Math.min(C.LAG_COMP_MAX_MS, ms));
}

function handleShoot(room, shooter, now, rand = Math.random) {
  if (!shooter.alive || room.match.phase !== 'live') return;
  const w = WEAPONS[shooter.weapon];
  const a = shooter.ammo[w.id];
  const isMelee = w.cat === 'melee';
  if (!shooter.owned.includes(shooter.weapon)) return;
  if (shooter.reloadEnd) return;
  if (now < shooter.nextShot - 30) {
    audit.record('rapid_fire', { pid: shooter.id, w: w.id });
    return;
  }
  if (!isMelee) {
    if (a.mag <= 0) {
      if (a.reserve > 0) startReload(room, shooter, now);
      else if (shooter.weapon !== 'knife' && shooter.owned.includes('knife')) {
        switchWeapon(room, shooter, 'knife', now);
      }
      return;
    }
    a.mag--;
  }
  shooter.nextShot = Math.max(shooter.nextShot, now - 30) + w.interval;

  const idle = shooter.lastShotAt ? now - shooter.lastShotAt : 1e9;
  shooter.spray = Math.max(0, shooter.spray - idle / (w.interval * 3));
  const sprayNow = Math.min(shooter.spray, w.sprayMax);
  shooter.spray = Math.min(sprayNow + 1, w.sprayMax);
  shooter.lastShotAt = now;

  const moveFactor = Math.min(shooter.speed / 5.6, 1.2);
  const airborne = now < shooter.airUntil;
  const spread = computeSpread(w, moveFactor, airborne, sprayNow, shooter.scoped);

  const origin = [shooter.x, shooter.y + (shooter.crouch ? C.CROUCH_EYE_HEIGHT : C.EYE_HEIGHT), shooter.z];
  const baseDir = dirFromAngles(shooter.yaw, shooter.pitch);

  const tRewind = now - rewindMs(shooter);
  const targets = [];
  for (const p of room.players.values()) {
    if (!p.alive || p.team === shooter.team) continue;
    const pos = p.posAt(tRewind);
    targets.push({ ref: p, x: pos.x, y: pos.y, z: pos.z, crouch: !!p.crouch });
  }

  const damage = new Map();
  let firstEnd = null;
  let firstHit = false;
  let firstWalls = 0;
  for (let i = 0; i < w.pellets; i++) {
    const dir = applySpread(baseDir, spread, rand);
    let r = traceRayPen(origin, dir, w.range, targets, w.pen, room.map);
    const doorHit = room.map && typeof room.map.rayDoor === 'function'
      ? room.map.rayDoor(origin, dir, w.range) : null;
    if (doorHit && doorHit.t <= r.t + 1e-5 && (!r.hit || doorHit.t < r.hit.t)) {
      room.damageMapDoor(doorHit.id, w.doorDamage || w.damage || 20, shooter);
      r = { t: doorHit.t, hit: null, mul: 1, walls: 0 };
    }
    if (i === 0) {
      firstEnd = [origin[0] + dir[0] * r.t, origin[1] + dir[1] * r.t, origin[2] + dir[2] * r.t];
      firstHit = !!r.hit;
      firstWalls = r.walls || 0;
    }
    if (r.hit) {
      const rec = damage.get(r.hit.ref) || { dmg: 0, head: false };
      rec.dmg += w.damage * (r.hit.head ? w.headMul : 1) * r.mul;
      if (r.walls > 0) rec.wallbang = true;
      rec.head = rec.head || r.hit.head;
      damage.set(r.hit.ref, rec);
    }
  }

  room.broadcast({
    t: 'shot', id: shooter.id, w: w.id,
    from: origin.map(r2), to: firstEnd.map(r2), h: firstHit ? 1 : 0, wb: firstWalls > 0 ? 1 : 0,
  });
  if (!isMelee && room.perception) {
    room.perception.noteNoise(shooter.x, shooter.y, shooter.z, shooter.team, now, 'shot', shooter.id);
  }

  for (const [victim, rec] of damage) {
    if (!victim.alive) continue;
    applyDamage(room, shooter, victim, Math.round(rec.dmg), rec.head, w, now);
  }

  room.sendSelf(shooter);
  if (!isMelee && a.mag === 0 && shooter.alive) {
    if (a.reserve > 0) startReload(room, shooter, now);
    else if (shooter.weapon !== 'knife' && shooter.owned.includes('knife')) {
      switchWeapon(room, shooter, 'knife', now);
    }
  }
}

function buy(room, p, item, now) {
  const m = room.match;
  if (!room.settings.economy) return 'Chế độ này không dùng tiền.';
  if (room.settings.mode === 'gungame') return 'Chế độ Gun Game tự nâng cấp vũ khí.';
  const liveStart = m.liveStartedAt || 0;
  const isTdm = room.settings.mode === 'tdm';
  const canBuy = isTdm || m.phase === 'freeze' || (m.phase === 'live' && now - liveStart < C.BUY_LIVE_MS);
  if (!canBuy) return 'Đã hết thời gian mua đồ.';
  if (!p.alive) return 'Bạn đã bị hạ, không mua được.';
  if (WEAPONS[item]) {
    const w = WEAPONS[item];
    if (p.owned.includes(item)) return 'Bạn đã có súng này.';
    if (w.price <= 0) return 'Súng này có sẵn.';
    if (p.money < w.price) return 'Không đủ tiền.';
    p.money -= w.price;
    p.owned = p.owned.filter((id) => WEAPONS[id].cat !== w.cat);
    p.owned.push(item);
    p.ammo[item] = { mag: w.mag, reserve: w.reserve };
    p.weapon = item;
    p.reloadEnd = 0;
    p.nextShot = now + 400;
    p.spray = 0;
  } else if (GEAR[item]) {
    const g = GEAR[item];
    if (g.type === 'armor' && p.armor >= 100) return 'Bạn đã có đủ giáp.';
    if (g.type === 'nade' && p.nades[item] >= g.max) return 'Bạn đã mang tối đa loại này.';
    if (g.type === 'kit') {
      if (p.team === 'A') return 'Chỉ phe phòng thủ (B) mới dùng bộ gỡ bom.';
      if (p.hasKit) return 'Bạn đã có bộ gỡ bom.';
    }
    if (p.money < g.price) return 'Không đủ tiền.';
    p.money -= g.price;
    if (g.type === 'armor') p.armor = 100;
    else if (g.type === 'kit') p.hasKit = true;
    else p.nades[item]++;
  } else {
    audit.record('invalid_buy', { pid: p.id, item: String(item).slice(0, 24) });
    return 'Vật phẩm không tồn tại.';
  }
  p.send({ t: 'bought', item });
  room.sendSelf(p);
  return null;
}

function handleThrow(room, p, kind, now) {
  if (!p.alive || room.match.phase !== 'live') return;
  if (kind !== 'frag' && kind !== 'smoke') return;
  if (!(p.nades[kind] > 0)) return;
  if (now < (p.nextThrow || 0)) return;
  p.nades[kind]--;
  p.nextThrow = now + 500;
  throwGrenade(room, p, kind, dirFromAngles(p.yaw, p.pitch), now);
  if (room.perception) room.perception.noteNoise(p.x, p.y, p.z, p.team, now, 'nade', p.id);
  room.broadcast({ t: 'throw', id: p.id, kind });
  room.sendSelf(p);
}

module.exports = { buy, handleThrow, applyDamage, FRAG_WEAPON, GUNGAME_LADDER, handleShoot, startReload, finishReload, switchWeapon, rewindMs };
