'use strict';
const crypto = require('crypto');
const C = require('../config');
const { freshAmmo } = require('../combat/weapons');

class Player {
  constructor(id, name, ws) {
    this.id = id;
    this.name = name;
    this.ws = ws;
    this.token = crypto.randomBytes(12).toString('hex');
    this.connected = true;
    this.disconnectedAt = 0;
    this.isBot = false;
    this.level = 0;
    this.ai = null;

    this.team = null; // 'A' | 'B'
    this.ready = false;
    this.kills = 0;
    this.deaths = 0;
    this.assists = 0;

    this.alive = false;
    this.inRound = false;
    this.hp = C.MAX_HP;
    this.x = 0; this.y = 0; this.z = 0;
    this.yaw = 0; this.pitch = 0;
    this.speed = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.scoped = false;
    this.crouch = false;
    this.flashlight = false;

    this.weapon = 'pistol';
    this.ammo = freshAmmo();
    this.money = C.START_MONEY;
    this.owned = ['pistol', 'knife'];
    this.armor = 0;
    this.nades = { frag: 0, smoke: 0 };
    this.hasBomb = false;
    this.hasKit = false;
    this.bombAction = '';
    this.bombProgress = 0;
    this.reloadEnd = 0;
    this.nextShot = 0;
    this.spray = 0;
    this.lastShotAt = 0;
    this.lastStepNoiseAt = 0;

    this.budget = 3.5;
    this.vUp = C.RISE_CAP;
    this.vDown = C.FALL_CAP;
    this.riseSince = 0;
    this.airUntil = 0;
    this.airborne = false;
    this.ladderId = null;
    this.lastMoveAt = 0;
    this.lastCorrect = 0;

    this.rtt = 80;
    this.jitter = 4;
    this.lastPingAt = 0;

    this.ggTier = 0;
    this.respawnAt = 0;
    this.spawnProtectUntil = 0;
    this.damageContrib = new Map();
    this.history = [];
  }

  // keep = giữ lại đồ từ vòng trước; classic = chế độ không tiền; opts: { mode, gungameWeapon }
  spawn(s, now, keep = false, classic = false, opts = {}) {
    const mode = (opts && opts.mode) || 'competitive';
    this.alive = true;
    this.inRound = true;
    this.hp = C.MAX_HP;
    this.x = s.x; this.y = s.y; this.z = s.z;
    this.yaw = s.yaw; this.pitch = 0;
    this.speed = 0;
    this.hasBomb = false;
    this.bombAction = '';
    this.bombProgress = 0;
    this.flashlight = false;
    this.respawnAt = 0;
    this.damageContrib.clear();

    if (mode === 'gungame') {
      const ggW = opts.gungameWeapon || 'pistol';
      this.owned = ggW === 'knife' ? ['knife'] : [ggW, 'knife'];
      this.armor = 100;
      this.nades = { frag: 0, smoke: 0 };
      this.hasKit = false;
      this.weapon = ggW;
    } else if (classic) {
      this.owned = ['rifle', 'pistol', 'shotgun', 'knife'];
      this.armor = mode === 'casual' ? 100 : 0;
      this.nades = { frag: 0, smoke: 0 };
      this.hasKit = mode === 'casual' && this.team === 'B';
      this.weapon = this.bestWeapon();
    } else if (!keep) {
      this.owned = ['pistol', 'knife'];
      this.armor = mode === 'casual' ? 100 : 0;
      this.nades = { frag: 0, smoke: 0 };
      this.hasKit = mode === 'casual' && this.team === 'B';
      this.weapon = this.bestWeapon();
    } else {
      if (!this.owned.includes('knife')) this.owned.push('knife');
      if (mode === 'casual') {
        if (this.armor < 100) this.armor = 100;
        if (this.team === 'B') this.hasKit = true;
      }
      this.weapon = this.bestWeapon();
    }

    this.ammo = freshAmmo();
    this.reloadEnd = 0;
    this.nextShot = now + 300;
    this.spray = 0;
    this.lastShotAt = 0;
    this.budget = 3.5;
    this.vUp = C.RISE_CAP;
    this.vDown = C.FALL_CAP;
    this.riseSince = 0;
    this.airUntil = 0;
    this.airborne = false;
    this.ladderId = null;
    this.lastMoveAt = now;
    this.spawnProtectUntil = (mode === 'tdm' || mode === 'gungame') ? now + 1800 : 0;
    this.history.length = 0;
    this.pushHistory(now);
  }

  addMoney(n) {
    this.money = Math.max(0, Math.min(C.MAX_MONEY, this.money + n));
  }

  bestWeapon() {
    const { WEAPONS } = require('../combat/weapons');
    const prim = this.owned.find((id) => WEAPONS[id] && WEAPONS[id].cat === 'primary');
    return prim || this.owned.find((id) => WEAPONS[id]) || 'pistol';
  }

  pushHistory(now) {
    const h = this.history;
    h.push({ t: now, x: this.x, y: this.y, z: this.z });
    while (h.length > 2 && now - h[0].t > C.HISTORY_MS) h.shift();
  }

  posAt(t) {
    const h = this.history;
    const n = h.length;
    if (n === 0) return { x: this.x, y: this.y, z: this.z };
    if (t >= h[n - 1].t) return { x: this.x, y: this.y, z: this.z };
    if (t <= h[0].t) return h[0];
    for (let i = n - 1; i > 0; i--) {
      const a = h[i - 1];
      const b = h[i];
      if (t >= a.t) {
        const k = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
      }
    }
    return h[0];
  }

  attach(ws) {
    this.ws = ws;
    this.connected = true;
    this.disconnectedAt = 0;
  }

  send(obj) {
    this.sendRaw(JSON.stringify(obj));
  }

  sendRaw(str) {
    const ws = this.ws;
    if (!this.connected || !ws || ws.readyState !== 1) return;
    if (ws.bufferedAmount > 1e6) return;
    try { ws.send(str); } catch { /* bỏ qua */ }
  }
}

module.exports = { Player };
