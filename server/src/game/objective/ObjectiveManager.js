'use strict';
const C = require('../../config');
const { deriveBombSites, findNearestSite, supportHeightAt } = require('./BombSite');
const { applyDamage } = require('../../combat/combat');

const r2 = (v) => Math.round(v * 100) / 100;
const C4_WEAPON = { id: 'c4', name: 'BOM C4', reward: 0 };

class ObjectiveManager {
  constructor(room) {
    this.room = room;
    this.pickupCooldown = new Map();
    this.reset();
  }

  reset() {
    this.sites = deriveBombSites(this.room.map && this.room.map.data, this.room.map);
    this.state = 'idle'; // idle | carried | dropped | planting | planted | defused | exploded
    this.carrierId = 0;
    this.siteId = '';
    this.pos = { x: 0, y: 0, z: 0 };
    this.plantedAt = 0;
    this.explodeAt = 0;
    this.actionPlayerId = 0;
    this.actionType = '';
    this.actionStartedAt = 0;
    this.actionDuration = 0;
    this.pickupCooldown.clear();
  }

  isPlanted() {
    return this.state === 'planted';
  }

  onRoundStart(now) {
    this.reset();
    const teamA = [];
    for (const p of this.room.players.values()) {
      p.hasBomb = false;
      p.bombAction = '';
      p.bombProgress = 0;
      if (p.team === 'A' && p.alive) teamA.push(p);
    }
    if (!teamA.length) {
      this.state = 'idle';
      return;
    }
    let carrier = null;
    if (this.room.match.round <= 1) {
      carrier = teamA.find((p) => !p.isBot) || teamA[0];
    } else {
      const idx = (this.room.match.round - 1) % teamA.length;
      carrier = teamA[idx];
    }
    carrier.hasBomb = true;
    this.state = 'carried';
    this.carrierId = carrier.id;
    this.pos = { x: carrier.x, y: carrier.y || 0, z: carrier.z };
    this.room.sendSelf(carrier);
    this.room.broadcast({ t: 'bomb_event', kind: 'carrier', by: carrier.id, ts: now });
  }

  dropBomb(player, now, thrown = false) {
    if (!player || !player.hasBomb) return false;
    if (this.state !== 'carried' && !(this.state === 'planting' && this.actionPlayerId === player.id)) return false;

    const map = this.room.map;
    let dx = player.x;
    let dz = player.z;
    let dy = supportHeightAt(map, dx, dz, player.y || 0);
    if (thrown) {
      const tx = player.x - Math.sin(player.yaw || 0) * 1.15;
      const tz = player.z - Math.cos(player.yaw || 0) * 1.15;
      const ty = supportHeightAt(map, tx, tz, player.y || 0);
      if (map && !map.insideWall(tx, ty, tz, false)) {
        dx = tx; dz = tz; dy = ty;
      }
    }

    player.hasBomb = false;
    player.bombAction = '';
    player.bombProgress = 0;
    this.state = 'dropped';
    this.carrierId = 0;
    this.actionPlayerId = 0;
    this.actionType = '';
    this.actionStartedAt = 0;
    this.actionDuration = 0;
    this.siteId = '';
    this.pos = { x: dx, y: dy, z: dz };
    if (thrown) this.pickupCooldown.set(player.id, now + 1200);

    this.room.sendSelf(player);
    this.room.broadcast({ t: 'bomb_event', kind: 'dropped', by: player.id, x: r2(dx), y: r2(dy), z: r2(dz) });
    return true;
  }

  cancelAction(now, notify = true) {
    if (!this.actionPlayerId) return;
    const actor = this.room.players.get(this.actionPlayerId);
    const prevType = this.actionType;
    this.actionPlayerId = 0;
    this.actionType = '';
    this.actionStartedAt = 0;
    this.actionDuration = 0;
    if (this.state === 'planting') {
      this.state = actor && actor.hasBomb ? 'carried' : 'dropped';
      this.siteId = '';
    }
    if (actor) {
      actor.bombAction = '';
      actor.bombProgress = 0;
      if (notify) this.room.sendSelf(actor);
    }
    if (notify && prevType) {
      this.room.broadcast({ t: 'bomb_event', kind: 'cancel', action: prevType, ts: now });
    }
  }

  startAction(player, action, now) {
    if (!player || !player.alive || this.room.match.phase !== 'live') return null;

    if (action === 'drop') {
      this.dropBomb(player, now, true);
      return null;
    }
    if (action === 'stop') {
      if (this.actionPlayerId === player.id) this.cancelAction(now, true);
      return null;
    }

    if (action === 'plant') {
      if (player.team !== 'A' || !player.hasBomb) return 'Bạn không giữ bom C4.';
      if (this.state === 'planting' && this.actionPlayerId === player.id) return null;
      if (this.state !== 'carried') return 'Không thể đặt bom lúc này.';
      const site = findNearestSite(this.sites, player.x, player.y, player.z, C.PLANT_RADIUS);
      if (!site) return 'Hãy di chuyển vào khu vực A hoặc B để đặt bom.';
      this.state = 'planting';
      this.siteId = site.id;
      this.actionPlayerId = player.id;
      this.actionType = 'plant';
      this.actionStartedAt = now;
      this.actionDuration = C.PLANT_MS;
      this.pos = { x: player.x, y: supportHeightAt(this.room.map, player.x, player.z, player.y || 0), z: player.z };
      player.bombAction = 'plant';
      player.bombProgress = 0;
      player.scoped = false;
      this.room.sendSelf(player);
      this.room.broadcast({ t: 'bomb_event', kind: 'planting', by: player.id, site: site.id });
      return null;
    }

    if (action === 'defuse') {
      if (player.team !== 'B' || this.state !== 'planted') return 'Chưa có bom được đặt.';
      if (this.actionPlayerId === player.id && this.actionType === 'defuse') return null;
      if (this.actionPlayerId && this.actionPlayerId !== player.id) {
        const other = this.room.players.get(this.actionPlayerId);
        if (other && other.alive) return 'Đồng đội đang gỡ bom.';
        this.cancelAction(now, false);
      }
      const dist = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
      if (dist > C.DEFUSE_RADIUS || Math.abs((player.y || 0) - this.pos.y) > 2.2) {
        return 'Hãy tiến sát quả bom C4 để gỡ.';
      }
      this.actionPlayerId = player.id;
      this.actionType = 'defuse';
      this.actionStartedAt = now;
      this.actionDuration = player.hasKit ? C.DEFUSE_KIT_MS : C.DEFUSE_MS;
      player.bombAction = 'defuse';
      player.bombProgress = 0;
      player.scoped = false;
      this.room.sendSelf(player);
      this.room.broadcast({ t: 'bomb_event', kind: 'defusing', by: player.id, site: this.siteId, kit: player.hasKit ? 1 : 0 });
      return null;
    }

    return null;
  }

  stopAction(player, now = Date.now()) {
    if (player && this.actionPlayerId === player.id) this.cancelAction(now, true);
  }

  triggerExplosion(now) {
    if (this.state === 'exploded' || this.state === 'defused') return;
    if (this.room.match.phase !== 'live') return;
    this.state = 'exploded';
    this.actionPlayerId = 0;
    this.actionType = '';
    const { x, y, z } = this.pos;

    this.room.broadcast({ t: 'boom', kind: 'c4', p: [r2(x), r2(y), r2(z)], r: 16 });
    this.room.broadcast({ t: 'bomb_event', kind: 'exploded', site: this.siteId });

    for (const p of [...this.room.players.values()]) {
      if (!p.alive) continue;
      p.bombAction = '';
      p.bombProgress = 0;
      const d = Math.hypot(p.x - x, (p.y || 0) - y, p.z - z);
      if (d < 16) {
        const dmg = Math.max(15, Math.round(180 * (1 - d / 16)));
        applyDamage(this.room, p, p, dmg, false, C4_WEAPON, now);
      }
    }

    const winner = this.room.match.oneSided() ? null : 'A';
    this.room.match.endRound(winner, now, 'exploded');
  }

  update(now) {
    if (this.room.match.phase !== 'live') return;

    // 1. Theo dõi người giữ bom hoặc nhặt bom rơi
    if (this.state === 'carried') {
      const carrier = this.room.players.get(this.carrierId);
      if (carrier && carrier.alive) {
        this.pos = { x: carrier.x, y: carrier.y || 0, z: carrier.z };
      } else {
        this.state = 'dropped';
        this.carrierId = 0;
      }
    } else if (this.state === 'dropped') {
      for (const p of this.room.players.values()) {
        if (!p.alive || p.team !== 'A') continue;
        if (now < (this.pickupCooldown.get(p.id) || 0)) continue;
        const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
        if (d <= 1.4 && Math.abs((p.y || 0) - this.pos.y) <= 1.6) {
          p.hasBomb = true;
          this.state = 'carried';
          this.carrierId = p.id;
          this.room.sendSelf(p);
          this.room.broadcast({ t: 'bomb_event', kind: 'pickup', by: p.id });
          break;
        }
      }
    }

    // 2. Theo dõi tiến trình đặt / gỡ bom
    if (this.actionPlayerId) {
      const actor = this.room.players.get(this.actionPlayerId);
      let valid = !!(actor && actor.alive && actor.connected);
      if (valid) {
        if ((actor.speed || 0) > 2.2) valid = false;
        if (this.actionType === 'plant') {
          if (!actor.hasBomb || !findNearestSite(this.sites, actor.x, actor.y, actor.z, C.PLANT_RADIUS)) valid = false;
        } else if (this.actionType === 'defuse') {
          const dist = Math.hypot(actor.x - this.pos.x, actor.z - this.pos.z);
          if (this.state !== 'planted' || dist > C.DEFUSE_RADIUS || Math.abs((actor.y || 0) - this.pos.y) > 2.2) valid = false;
        }
      }

      if (!valid) {
        this.cancelAction(now, true);
      } else {
        const prog = Math.max(0, Math.min(1, (now - this.actionStartedAt) / Math.max(1, this.actionDuration)));
        actor.bombProgress = Math.round(prog * 100) / 100;
        if (now - this.actionStartedAt >= this.actionDuration) {
          if (this.actionType === 'plant') {
            actor.hasBomb = false;
            actor.bombAction = '';
            actor.bombProgress = 0;
            if (this.room.settings.economy) actor.addMoney(C.BOMB_REWARD);
            this.state = 'planted';
            this.carrierId = 0;
            this.actionPlayerId = 0;
            this.actionType = '';
            this.plantedAt = now;
            this.explodeAt = now + C.BOMB_MS;
            this.room.match.phaseEnd = this.explodeAt;
            this.room.sendSelf(actor);
            this.room.broadcastRound(now);
            this.room.broadcast({
              t: 'bomb_event',
              kind: 'planted',
              by: actor.id,
              site: this.siteId,
              x: r2(this.pos.x),
              y: r2(this.pos.y),
              z: r2(this.pos.z),
              explodeMs: C.BOMB_MS,
            });
          } else if (this.actionType === 'defuse') {
            actor.bombAction = '';
            actor.bombProgress = 0;
            if (this.room.settings.economy) actor.addMoney(C.BOMB_REWARD);
            this.state = 'defused';
            this.actionPlayerId = 0;
            this.actionType = '';
            this.room.sendSelf(actor);
            this.room.broadcast({ t: 'bomb_event', kind: 'defused', by: actor.id, site: this.siteId });
            const winner = this.room.match.oneSided() ? null : 'B';
            this.room.match.endRound(winner, now, 'defused');
            return;
          }
        }
      }
    }

    // 3. Kiểm tra nổ bom
    if (this.state === 'planted' && now >= this.explodeAt) {
      this.triggerExplosion(now);
    }
  }

  serialize(now) {
    if (this.state === 'idle') return null;
    const actor = this.actionPlayerId ? this.room.players.get(this.actionPlayerId) : null;
    return {
      st: this.state,
      site: this.siteId || '',
      cid: this.carrierId || 0,
      ap: this.actionPlayerId || 0,
      at: this.actionType || '',
      p: actor ? Math.round((actor.bombProgress || 0) * 100) / 100 : 0,
      x: r2(this.pos.x),
      y: r2(this.pos.y),
      z: r2(this.pos.z),
      rem: this.state === 'planted' ? Math.max(0, this.explodeAt - now) : 0,
    };
  }
}

module.exports = { ObjectiveManager };
