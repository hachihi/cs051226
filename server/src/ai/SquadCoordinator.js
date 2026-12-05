'use strict';

class SquadCoordinator {
  constructor() {
    this.round = -1;
    this.attackSiteId = 'A';
    this.roles = new Map();
    this.leaders = { A: 0, B: 0 };
    this.contacts = { A: null, B: null };
  }

  noteTeamContact(team, x, y, z, now) {
    if (team !== 'A' && team !== 'B') return;
    this.contacts[team] = { x, y: y || 0, z, at: now };
  }

  ensureRound(room, objective) {
    const r = room.match ? room.match.round : 0;
    if (this.round === r) return;
    this.round = r;
    const sites = (objective && objective.sites) || [];
    if (sites.length >= 2) {
      this.attackSiteId = sites[Math.floor(Math.random() * sites.length)].id;
    } else {
      this.attackSiteId = 'A';
    }
    this.roles.clear();
    this.leaders = { A: 0, B: 0 };
    this.contacts = { A: null, B: null };

    const aBots = [];
    const bBots = [];
    for (const p of room.players.values()) {
      if (!p.team || !p.isBot) continue;
      if (p.team === 'A') aBots.push(p);
      else bBots.push(p);
    }

    // Chọn Squad Leader có cấp độ cao nhất mỗi đội
    const pickLeader = (list) => {
      let best = null;
      for (const p of list) {
        if (!best || (p.level || 1) > (best.level || 1)) best = p;
      }
      return best ? best.id : 0;
    };
    this.leaders.A = pickLeader(aBots);
    this.leaders.B = pickLeader(bBots);

    aBots.forEach((p, idx) => {
      if (p.hasBomb) this.roles.set(p.id, 'planter');
      else if (p.id === this.leaders.A) this.roles.set(p.id, 'entry');
      else if (idx % 3 === 1) this.roles.set(p.id, 'flanker');
      else this.roles.set(p.id, 'support');
    });

    const bRoles = ['anchorA', 'anchorB', 'rotator', 'defuser', 'anchorA'];
    bBots.forEach((p, idx) => {
      if (p.hasKit && !this.roles.has(p.id)) this.roles.set(p.id, 'defuser');
      else this.roles.set(p.id, bRoles[idx % bRoles.length]);
    });
  }

  getRole(p) {
    return this.roles.get(p.id) || (p.team === 'A' ? 'support' : 'rotator');
  }

  isLeader(p) {
    return p && (this.leaders[p.team] === p.id);
  }

  getSite(objective, id) {
    const sites = (objective && objective.sites) || [];
    return sites.find((s) => s.id === id) || sites[0] || { id: 'A', x: 14, y: 0, z: 0 };
  }

  objectiveFor(room, p, objective, now = Date.now()) {
    const mode = room.settings && room.settings.mode ? room.settings.mode : 'competitive';
    this.ensureRound(room, objective);
    const role = this.getRole(p);

    // Chế độ TDM / Gun Game: phối hợp theo khu vực giao tranh & tin báo đồng đội
    if (mode === 'tdm' || mode === 'gungame' || !objective || objective.state === 'idle' || !objective.sites || !objective.sites.length) {
      const contact = this.contacts[p.team];
      if (contact && now - contact.at < 7000 && Math.hypot(contact.x - p.x, contact.z - p.z) > 6) {
        const off = role === 'flanker' ? ((p.id % 2 ? 1 : -1) * 5.5) : (((p.id % 3) - 1) * 2.5);
        return { kind: 'squad_push', x: contact.x + off, y: contact.y, z: contact.z - off * 0.6 };
      }
      return null;
    }

    const st = objective.state;
    const altId = this.attackSiteId === 'A' ? 'B' : 'A';

    if (p.team === 'A') {
      if (st === 'planted') {
        const jitter = ((p.id % 5) - 2) * 1.9;
        return { kind: 'guard_planted', x: objective.pos.x + jitter, y: objective.pos.y, z: objective.pos.z - jitter * 0.7 };
      }
      if (p.hasBomb) {
        const target = this.getSite(objective, this.attackSiteId);
        return { kind: 'plant_site', site: target, x: target.x, y: target.y || 0, z: target.z };
      }
      if (st === 'dropped') {
        return { kind: 'recover_bomb', x: objective.pos.x, y: objective.pos.y || 0, z: objective.pos.z };
      }
      const target = role === 'flanker'
        ? this.getSite(objective, altId)
        : this.getSite(objective, this.attackSiteId);
      const jitter = role === 'entry' ? 0 : ((p.id % 4) - 1.5) * 2.2;
      return { kind: 'attack_site', site: target, x: target.x + jitter, y: target.y || 0, z: target.z + jitter };
    }

    // Phe B (Cảnh sát)
    if (st === 'planted') {
      if (role === 'flanker' || (role === 'anchorA' && (p.id % 2 === 1))) {
        const ring = ((p.id % 4) - 1.5) * 2.4;
        return { kind: 'retake_defuse', x: objective.pos.x + ring, y: objective.pos.y || 0, z: objective.pos.z - ring * 0.6 };
      }
      return { kind: 'retake_defuse', x: objective.pos.x, y: objective.pos.y || 0, z: objective.pos.z };
    }
    if (st === 'dropped') {
      return { kind: 'camp_dropped', x: objective.pos.x, y: objective.pos.y || 0, z: objective.pos.z };
    }
    if (role === 'rotator') {
      const contact = this.contacts.B;
      if (contact && now - contact.at < 8000) {
        return { kind: 'squad_push', x: contact.x, y: contact.y, z: contact.z };
      }
    }
    if (role === 'anchorA') {
      const sA = this.getSite(objective, 'A');
      return { kind: 'hold_site', site: sA, x: sA.x, y: sA.y || 0, z: sA.z };
    }
    if (role === 'anchorB') {
      const sB = this.getSite(objective, 'B');
      return { kind: 'hold_site', site: sB, x: sB.x, y: sB.y || 0, z: sB.z };
    }
    const mid = this.getSite(objective, (p.id % 2 === 0) ? 'A' : 'B');
    return { kind: 'patrol_site', site: mid, x: mid.x, y: mid.y || 0, z: mid.z };
  }
}

module.exports = { SquadCoordinator };
