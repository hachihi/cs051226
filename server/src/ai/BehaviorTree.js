'use strict';
const { WEAPONS } = require('../combat/weapons');
const { isPenetrableCover } = require('./Perception');

const STATUS = { SUCCESS: 1, FAILURE: 2, RUNNING: 3 };

class Selector {
  constructor(nodes) { this.nodes = nodes; }
  tick(ctx) {
    for (let i = 0; i < this.nodes.length; i++) {
      const res = this.nodes[i].tick(ctx);
      if (res !== STATUS.FAILURE) return res;
    }
    return STATUS.FAILURE;
  }
}

class Sequence {
  constructor(nodes) { this.nodes = nodes; }
  tick(ctx) {
    for (let i = 0; i < this.nodes.length; i++) {
      const res = this.nodes[i].tick(ctx);
      if (res !== STATUS.SUCCESS) return res;
    }
    return STATUS.SUCCESS;
  }
}

class Condition {
  constructor(fn) { this.fn = fn; }
  tick(ctx) { return this.fn(ctx) ? STATUS.SUCCESS : STATUS.FAILURE; }
}

class Action {
  constructor(fn) { this.fn = fn; }
  tick(ctx) { return this.fn(ctx); }
}

function buildTacticalTree(ops) {
  const manageAmmo = new Action(({ room, p, enemy, now }) => {
    const w = WEAPONS[p.weapon];
    p.scoped = !!(w && w.scope);
    const a = p.ammo[w.id];
    if (!p.reloadEnd && a && w.cat !== 'melee') {
      if (a.mag === 0) {
        const sec = p.owned.find((id) => WEAPONS[id] && WEAPONS[id].cat === 'secondary' && p.ammo[id].mag > 0);
        if (enemy && sec && p.ai.L.mode === 'peek' && sec !== p.weapon) ops.switchWeapon(room, p, sec, now);
        else ops.startReload(room, p, now);
      } else if (!enemy && a.mag < w.mag * 0.45 && !p.bombAction) {
        ops.startReload(room, p, now);
      }
    }
    return STATUS.FAILURE;
  });

  // Rút lui tìm chỗ nấp khi đang nạp đạn trước mặt địch hoặc máu thấp (cấp Khá+)
  const retreatToCover = new Sequence([
    new Condition(({ p, enemy, enemyDist, now }) => {
      if (!enemy || p.ai.level < 3 || p.bombAction) return false;
      if (enemyDist < 4.5) return false;
      const lowHpRetreat = p.hp < 32 && p.ai.level >= 4 && now > (p.ai.nextRetreat || 0);
      const reloadRetreat = !!p.reloadEnd && enemyDist < 28;
      return reloadRetreat || lowHpRetreat;
    }),
    new Action(({ room, p, nav, enemy, now, dt }) => {
      ops.retreatTick(room, p, nav, enemy, now, dt);
      return STATUS.SUCCESS;
    }),
  ]);

  // Nếu đang đặt/gỡ bom mà không bị ép bắn cận chiến, giữ vững động tác cho xong
  const holdActiveObjective = new Sequence([
    new Condition(({ room, p, enemy, enemyDist }) => {
      const obj = room.objective;
      if (!obj || obj.actionPlayerId !== p.id) return false;
      if (enemy && enemyDist < 12) {
        obj.stopAction(p);
        return false;
      }
      return true;
    }),
    new Action(({ p }) => {
      p.speed = 0;
      p.crouch = true;
      return STATUS.SUCCESS;
    }),
  ]);

  // Đặt bom khi đang cầm C4 và đã vào site
  const tryPlantBomb = new Sequence([
    new Condition(({ room, p, enemy, enemyDist }) => {
      const obj = room.objective;
      if (!obj || !p.hasBomb || obj.state !== 'carried') return false;
      if (enemy && enemyDist < 14) return false;
      return !!ops.findSiteNear(obj.sites, p.x, p.y, p.z, 3.2);
    }),
    new Action(({ room, p, now }) => {
      p.speed = 0;
      p.crouch = true;
      room.objective.startAction(p, 'plant', now);
      return STATUS.SUCCESS;
    }),
  ]);

  // Gỡ bom khi phe B áp sát bom đã đặt và an toàn hoặc sắp nổ
  const tryDefuseBomb = new Sequence([
    new Condition(({ room, p, enemy, enemyDist, now }) => {
      const obj = room.objective;
      if (!obj || p.team !== 'B' || obj.state !== 'planted') return false;
      if (obj.actionPlayerId && obj.actionPlayerId !== p.id) return false;
      const dist = Math.hypot(p.x - obj.pos.x, p.z - obj.pos.z);
      if (dist > 2.0 || Math.abs((p.y || 0) - obj.pos.y) > 2.0) return false;
      const urgent = obj.explodeAt - now < (p.hasKit ? 5500 : 8500);
      if (enemy && enemyDist < 14 && !urgent) return false;
      return true;
    }),
    new Action(({ room, p, now }) => {
      p.speed = 0;
      p.crouch = true;
      const dx = room.objective.pos.x - p.x;
      const dz = room.objective.pos.z - p.z;
      p.yaw = Math.atan2(-dx, -dz);
      room.objective.startAction(p, 'defuse', now);
      return STATUS.SUCCESS;
    }),
  ]);

  // Giao tranh khi nhìn thấy địch hoặc prefire trong thời gian rất ngắn nếu vật cản thực sự xuyên được
  const engageEnemy = new Sequence([
    new Condition(({ room, eye, enemy, p, now }) => {
      if (enemy) return true;
      const ai = p.ai; const L = ai.L;
      if (!ai.lastKnown || ai.heardOnly || !L.prefire || !ai.lostAt) return false;
      if (now - ai.lostAt > 550) return false;
      const w = WEAPONS[p.weapon];
      if (!w || w.pen < 0.5) return false;
      return isPenetrableCover(room, eye, [ai.lastKnown.x, (ai.lastKnown.y || 0) + 1.1, ai.lastKnown.z], w.pen);
    }),
    new Action(({ room, p, eyeY, enemy, enemyDist, now, dt }) => {
      p.crouch = false;
      ops.combatTick(room, p, eyeY, enemy, enemyDist, now, dt);
      return STATUS.SUCCESS;
    }),
  ]);

  // Di chuyển theo mục tiêu chiến thuật
  const navigateTactical = new Action(({ room, p, nav, squad, now, dt }) => {
    p.crouch = false;
    ops.navigateTick(room, p, nav, squad, now, dt);
    return STATUS.SUCCESS;
  });

  return new Selector([
    manageAmmo,
    retreatToCover,
    holdActiveObjective,
    tryDefuseBomb,
    tryPlantBomb,
    engageEnemy,
    navigateTactical,
  ]);
}

module.exports = { STATUS, Selector, Sequence, Condition, Action, buildTacticalTree };
