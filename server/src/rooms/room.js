'use strict';
const lift = require('../game/lift');
const crypto = require('crypto');
const C = require('../config');
const { Match } = require('../game/match');
const { WEAPONS } = require('../combat/weapons');
const { finishReload, applyDamage, FRAG_WEAPON } = require('../combat/combat');
const { updateGrenades } = require('../game/grenades');
const { getMap, GameMap, listMaps } = require('../game/map');
const { Player } = require('./player');
const { BotAI, updateBots, LEVEL_NAMES, FAKE_WS, navFor } = require('../game/bots');
const { ObjectiveManager } = require('../game/objective/ObjectiveManager');
const { Perception } = require('../ai/Perception');
const { SquadCoordinator } = require('../ai/SquadCoordinator');
const { getLadderById, findAttachCandidate, findStepOutStop, isLandingOccupied } = require('../game/ladder');

let botSeq = 0;

const r2 = (v) => Math.round(v * 100) / 100;
const VALID_MODES = ['competitive', 'casual', 'tdm', 'gungame', 'custom'];

function hashRoomPassword(pin, password) {
  return crypto.scryptSync(String(password), `hachihi:${pin}`, 32).toString('hex');
}

class Room {
  constructor(pin, manager) {
    this.pin = pin;
    this.manager = manager;
    this.players = new Map();
    this.hostId = 0;
    this.passwordHash = '';
    this.mapVotes = new Map();
    this.kickVotes = new Map();
    this.settings = {
      economy: process.env.HACHIHI_ECONOMY !== '0',
      rounds: C.ROUNDS_TO_WIN,
      roundSec: Math.round(C.ROUND_MS / 1000),
      map: 'pho_cong_nghe',
      mode: 'competitive',
      region: 'asia-vn',
      adaptiveBots: false,
      hasPassword: false,
      tdmTarget: 25,
    };
    this.map = new GameMap(getMap(this.settings.map).data);
    this.mapLightStates = {};
    this.mapDoorStates = {};
    this.mapBrokenDoors = {};
    this.mapDoorHealth = {};
    this.grenades = [];
    this.smokes = [];
    this.objective = new ObjectiveManager(this);
    this.perception = new Perception();
    this.squad = new SquadCoordinator();
    this.match = new Match(this);
  }

  setPassword(pw) {
    const clean = typeof pw === 'string' ? pw.trim().slice(0, 24) : '';
    if (!clean) {
      this.passwordHash = '';
      this.settings.hasPassword = false;
    } else {
      this.passwordHash = hashRoomPassword(this.pin, clean);
      this.settings.hasPassword = true;
    }
  }

  verifyPassword(pw) {
    if (!this.passwordHash) return true;
    if (typeof pw !== 'string' || !pw.trim()) return false;
    const cand = Buffer.from(hashRoomPassword(this.pin, pw.trim().slice(0, 24)), 'hex');
    const stored = Buffer.from(this.passwordHash, 'hex');
    if (cand.length !== stored.length) return false;
    return crypto.timingSafeEqual(cand, stored);
  }

  teamCount(team) {
    let n = 0;
    for (const p of this.players.values()) if (p.team === team) n++;
    return n;
  }

  findByToken(token) {
    if (typeof token !== 'string') return null;
    for (const p of this.players.values()) if (p.token === token) return p;
    return null;
  }

  nameTaken(name) {
    const low = name.toLowerCase();
    for (const p of this.players.values()) if (p.name.toLowerCase() === low) return true;
    return false;
  }

  addPlayer(p) {
    if (this.players.size >= C.MAX_PER_TEAM * 2) return false;
    const team = this.teamCount('A') <= this.teamCount('B') ? 'A' : 'B';
    if (this.teamCount(team) >= C.MAX_PER_TEAM) return false;
    p.team = team;
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    return true;
  }

  switchTeam(p, team) {
    if (this.match.phase !== 'lobby') return false;
    if (team !== 'A' && team !== 'B') return false;
    if (p.team === team) return true;
    if (this.teamCount(team) >= C.MAX_PER_TEAM) return false;
    p.team = team;
    this.sendInfo();
    return true;
  }

  toggleReady(p) {
    if (!p || this.match.phase !== 'lobby') return false;
    p.ready = !p.ready;
    this.sendInfo();
    return true;
  }

  balanceTeams(requester) {
    if (requester.id !== this.hostId) return 'Chỉ chủ phòng mới cân bằng đội được.';
    if (this.match.phase !== 'lobby') return 'Chỉ cân bằng đội được ở phòng chờ.';
    const humans = [...this.players.values()].filter((p) => !p.isBot);
    const bots = [...this.players.values()].filter((p) => p.isBot);
    const all = [...humans, ...bots];
    let cA = 0; let cB = 0;
    for (const m of all) {
      if (cA <= cB) { m.team = 'A'; cA++; }
      else { m.team = 'B'; cB++; }
    }
    this.sendInfo();
    return null;
  }

  voteMap(p, mapId) {
    if (this.match.phase !== 'lobby' && this.match.phase !== 'matchEnd') return 'Chỉ bỏ phiếu bản đồ ở phòng chờ hoặc cuối trận.';
    if (typeof mapId !== 'string' || !listMaps().some((m) => m.id === mapId)) return 'Bản đồ không hợp lệ.';
    this.mapVotes.set(p.id, mapId);
    const humans = [...this.players.values()].filter((x) => !x.isBot && x.connected).length;
    const tally = {};
    for (const v of this.mapVotes.values()) tally[v] = (tally[v] || 0) + 1;
    const needed = Math.max(1, Math.ceil(humans * 0.55));
    const winner = Object.entries(tally).find(([, c]) => c >= needed);
    this.broadcast({ t: 'vote', kind: 'map', mapId, tally, needed });
    if (winner && winner[0] !== this.settings.map) {
      this._applyMap(winner[0]);
      this.mapVotes.clear();
      this.broadcast({ t: 'notice', code: 'map_voted', msg: `Bản đồ đã chuyển sang ${this.map.name} theo phiếu bầu.` });
      this.sendInfo();
    }
    return null;
  }

  voteKick(p, targetId) {
    const target = this.players.get(targetId);
    if (!target || target.isBot) return 'Chỉ bỏ phiếu kick được người chơi.';
    if (target.id === p.id) return 'Không thể tự kick chính mình.';
    if (target.id === this.hostId) return 'Không thể bỏ phiếu kick chủ phòng.';
    let set = this.kickVotes.get(targetId);
    if (!set) { set = new Set(); this.kickVotes.set(targetId, set); }
    set.add(p.id);
    const humans = [...this.players.values()].filter((x) => !x.isBot && x.connected).length;
    const needed = Math.max(2, Math.ceil(humans * 0.6));
    this.broadcast({ t: 'vote', kind: 'kick', targetId, targetName: target.name, votes: set.size, needed });
    if (set.size >= needed) {
      this.kickVotes.delete(targetId);
      target.send({ t: 'kicked', msg: 'Bạn đã bị loại khỏi phòng theo phiếu bầu.' });
      this.removePlayer(targetId, Date.now());
      try { if (target.ws && target.ws.readyState === 1) target.ws.close(1000, 'kicked'); } catch { /* ignore */ }
    }
    return null;
  }

  hostKick(host, targetId) {
    if (host.id !== this.hostId) return 'Chỉ chủ phòng mới kick được người chơi.';
    const target = this.players.get(targetId);
    if (!target || target.id === host.id) return 'Không thể kick người chơi này.';
    if (target.isBot) return this.removeBot(host, targetId);
    target.send({ t: 'kicked', msg: 'Bạn đã bị chủ phòng mời ra khỏi phòng.' });
    this.removePlayer(targetId, Date.now());
    try { if (target.ws && target.ws.readyState === 1) target.ws.close(1000, 'kicked'); } catch { /* ignore */ }
    return null;
  }

  removePlayer(id, now = Date.now()) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.mapVotes.delete(id);
    this.kickVotes.delete(id);
    p.alive = false;
    p.connected = false;

    if (![...this.players.values()].some((x) => !x.isBot)) {
      this.players.clear();
      return;
    }
    if (this.hostId === id) {
      const list = [...this.players.values()].filter((x) => !x.isBot);
      const next = list.find((x) => x.connected) || list[0];
      this.hostId = next ? next.id : 0;
    }
    if (this.players.size === 0) return;

    if (this.objective) this.objective.dropBomb(p, now, false);
    this.sendInfo();
    this.notifyAlone();
    this.match.checkElimination(now);
  }

  botGuard(p) {
    if (p.id !== this.hostId) return 'Chỉ chủ phòng mới quản lý được máy.';
    if (this.match.phase !== 'lobby') return 'Chỉ chỉnh được ở phòng chờ.';
    return null;
  }

  addBot(p, team, level) {
    const e = this.botGuard(p);
    if (e) return e;
    if (team !== 'A' && team !== 'B') return 'Đội không hợp lệ.';
    if (this.teamCount(team) >= C.MAX_PER_TEAM) return 'Đội đã đủ người.';
    const lv = Number.isInteger(level) && level >= 1 && level <= 5 ? level : 2;
    let name;
    do name = `Máy ${LEVEL_NAMES[lv]} ${++botSeq}`; while (this.nameTaken(name));
    const bot = new Player(1000000 + botSeq, name, FAKE_WS());
    bot.isBot = true;
    bot.level = lv;
    bot.ready = true;
    bot.team = team;
    bot.ai = new BotAI(bot, lv);
    navFor(this.map);
    this.players.set(bot.id, bot);
    this.sendInfo();
    return null;
  }

  removeBot(p, id) {
    const e = this.botGuard(p);
    if (e) return e;
    const b = this.players.get(id);
    if (!b || !b.isBot) return 'Không tìm thấy máy này.';
    this.players.delete(id);
    this.sendInfo();
    return null;
  }

  moveMember(p, id, team) {
    const e = this.botGuard(p);
    if (e) return e;
    const m = this.players.get(id);
    if (!m) return 'Không tìm thấy người chơi.';
    if (team !== 'A' && team !== 'B') return 'Đội không hợp lệ.';
    if (m.team === team) return null;
    if (this.teamCount(team) >= C.MAX_PER_TEAM) return 'Đội đã đủ người.';
    m.team = team;
    this.sendInfo();
    return null;
  }

  connectedCount() {
    let n = 0;
    for (const p of this.players.values()) if (p.connected) n++;
    return n;
  }

  notifyAlone() {
    const a = this.teamCount('A');
    const b = this.teamCount('B');
    if (this.players.size === 0 || (a > 0 && b > 0)) return;
    const solo = this.players.size === 1;
    this.broadcast({
      t: 'notice',
      code: solo ? 'last_player' : 'one_side',
      msg: solo
        ? 'Bạn là người cuối cùng trong phòng. Phòng sẽ giữ nguyên cho tới khi bạn chọn "Rời phòng".'
        : 'Đối thủ đã rời phòng. Trận không tính điểm nữa; hãy bấm "Rời phòng" khi bạn muốn thoát.',
    });
  }

  _applyMap(mapId) {
    this.map = new GameMap(getMap(mapId).data);
    this.settings.map = this.map.id;
    this.mapLightStates = {};
    this.mapDoorStates = {};
    this.mapBrokenDoors = {};
    this.mapDoorHealth = {};
    for (const pl of this.players.values()) pl.ladderId = null;
    if (this.objective) this.objective.reset();
  }

  setSettings(p, m) {
    if (p.id !== this.hostId) return 'Chỉ chủ phòng mới đổi được tuỳ chọn.';
    if (this.match.phase !== 'lobby') return 'Chỉ đổi được ở phòng chờ.';
    if (typeof m.economy === 'boolean') this.settings.economy = m.economy;
    if (Number.isInteger(m.rounds) && m.rounds >= 3 && m.rounds <= 16) this.settings.rounds = m.rounds;
    if (Number.isInteger(m.roundSec) && m.roundSec >= 60 && m.roundSec <= 600) this.settings.roundSec = m.roundSec;
    if (typeof m.mode === 'string' && VALID_MODES.includes(m.mode)) {
      this.settings.mode = m.mode;
      if (m.mode === 'gungame') this.settings.economy = false;
    }
    if (typeof m.region === 'string' && m.region.length <= 20) this.settings.region = m.region.replace(/[^a-zA-Z0-9_-]/g, '') || 'asia-vn';
    if (typeof m.adaptiveBots === 'boolean') this.settings.adaptiveBots = m.adaptiveBots;
    if (Number.isInteger(m.tdmTarget) && m.tdmTarget >= 10 && m.tdmTarget <= 100) this.settings.tdmTarget = m.tdmTarget;
    if (typeof m.password === 'string') this.setPassword(m.password);
    if (typeof m.map === 'string' && m.map !== this.settings.map) {
      this._applyMap(m.map);
      this.mapVotes.clear();
    }
    this.sendInfo();
    return null;
  }

  publicSummary() {
    let humans = 0;
    let bots = 0;
    for (const p of this.players.values()) {
      if (p.isBot) bots++;
      else humans++;
    }
    return {
      pin: this.pin,
      map: this.settings.map,
      mode: this.settings.mode,
      region: this.settings.region,
      phase: this.match.phase,
      players: this.players.size,
      humans,
      bots,
      maxPlayers: C.MAX_PER_TEAM * 2,
      hasPassword: !!this.settings.hasPassword,
    };
  }

  toggleMapLight(p, id) {
    if (!p || !p.alive || typeof id !== 'string') return false;
    const room = (this.map.data.roomLights || []).find((r) => r.id === id);
    if (!room) return false;
    const sw = room.switch;
    const radius = room.radius || 2.2;
    const dy = Math.abs((p.y + 1.2) - sw[1]);
    if (dy > 2.4 || Math.hypot(p.x - sw[0], p.z - sw[2]) > radius + 0.25) return false;
    const on = !(this.mapLightStates[id] !== undefined ? this.mapLightStates[id] : room.on !== false);
    this.mapLightStates[id] = on;
    this.broadcast({ t: 'maplight', id, on: on ? 1 : 0 });
    return true;
  }

  toggleMapDoor(p, id) {
    if (!p || !p.alive || this.map.id !== 'mansion' || typeof id !== 'string') return false;
    const door = (this.map.data.doors || []).find((d) => d.id === id);
    if (!door || this.mapBrokenDoors[id]) return false;
    const pos = door.p;
    if (Math.hypot(p.x - pos[0], p.z - pos[2]) > (door.radius || 2.2) + 0.25) return false;
    const open = !(this.mapDoorStates[id] === true);
    this.mapDoorStates[id] = open;
    this.map.doorStates[id] = open;
    this.broadcast({ t: 'mapdoor', id, open: open ? 1 : 0 });
    return true;
  }

  damageMapDoor(id, damage, shooter) {
    if (this.map.id !== 'mansion' || typeof id !== 'string' || !(damage > 0)) return false;
    const door = (this.map.data.doors || []).find((d) => d.id === id && d.breakable !== false);
    if (!door || this.mapBrokenDoors[id]) return false;
    const maxHp = Number.isFinite(door.hp) ? Math.max(1, door.hp) : 150;
    const hp = this.mapDoorHealth[id] === undefined ? maxHp : this.mapDoorHealth[id];
    const nextHp = Math.max(0, hp - Math.max(1, damage));
    this.mapDoorHealth[id] = nextHp;
    if (nextHp <= 0) {
      this.mapBrokenDoors[id] = true;
      this.mapDoorStates[id] = true;
      this.map.doorBroken[id] = true;
      this.map.doorStates[id] = true;
      this.broadcast({ t: 'mapdoor', id, open: 1, broken: 1, by: shooter && shooter.id || 0 });
    } else {
      this.broadcast({ t: 'mapdoorhit', id, hp: nextHp, maxHp, by: shooter && shooter.id || 0 });
    }
    return true;
  }

  handleLadderAttach(p, ladderId) {
    if (!p || !p.alive || this.match.phase === 'lobby' || this.match.phase === 'freeze') {
      if (p) p.send({ t: 'ladder_res', action: 'attach', ok: false, msg: 'Chưa thể bám thang lúc này.' });
      return false;
    }
    const cand = findAttachCandidate(this.map.data, p.x, p.y, p.z);
    if (!cand || (typeof ladderId === 'string' && ladderId && cand.ladder.id !== ladderId)) {
      p.send({ t: 'ladder_res', action: 'attach', ok: false, msg: 'Hãy đứng gần chân thang hoặc cửa ra.' });
      return false;
    }
    if (this.map.insideWall(cand.ladder.climbX, cand.attachY, cand.ladder.climbZ, false)) {
      p.send({ t: 'ladder_res', action: 'attach', ok: false, msg: 'Không thể bám thang tại vị trí này.' });
      return false;
    }
    p.ladderId = cand.ladder.id;
    p.x = cand.ladder.climbX;
    p.y = cand.attachY;
    p.z = cand.ladder.climbZ;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.crouch = false;
    p.airborne = false;
    p.riseSince = 0;
    p.budget = 3.5;
    p.send({
      t: 'ladder_res',
      action: 'attach',
      ok: true,
      id: cand.ladder.id,
      x: p.x,
      y: p.y,
      z: p.z,
    });
    return true;
  }

  handleLadderExit(p, m) {
    if (!p || !p.alive || !p.ladderId) return false;
    const ladder = getLadderById(this.map.data, p.ladderId);
    if (!ladder) {
      p.ladderId = null;
      return false;
    }
    const wantGround = !!(m && m.ground) || (Math.abs(p.y - ladder.minY) <= 0.65 && !(m && typeof m.stopY === 'number' && m.stopY > ladder.minY + 0.5));
    if (wantGround) {
      if (Math.abs(p.y - ladder.minY) > 0.85) {
        p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'height', msg: 'Hãy leo xuống chân thang để rời thang.' });
        return false;
      }
      const fp = ladder.footPos || [ladder.climbX, ladder.minY, ladder.climbZ];
      if (this.map.insideWall(fp[0], fp[1], fp[2], false)) {
        p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'blocked', msg: 'Chân thang đang bị chắn.' });
        return false;
      }
      p.ladderId = null;
      p.x = fp[0]; p.y = fp[1]; p.z = fp[2];
      p.vx = 0; p.vy = 0; p.vz = 0;
      p.airborne = false;
      p.riseSince = 0;
      p.send({ t: 'ladder_res', action: 'exit', ok: true, id: ladder.id, ground: 1, x: p.x, y: p.y, z: p.z });
      return true;
    }

    const queryY = m && typeof m.stopY === 'number' ? m.stopY : p.y;
    const isDrop = !!(m && m.drop && ladder.allowDrop);
    const maxDy = isDrop ? 3.65 : 0.92;
    if (p.y < queryY - 0.92 || p.y > queryY + maxDy) {
      p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'no_stop', msg: 'Hãy leo tới ngang ban công hoặc cửa sổ để bước ra.' });
      return false;
    }
    const stop = findStepOutStop(ladder, queryY);
    if (!stop) {
      p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'no_stop', msg: 'Chưa tới ban công, cửa sổ hoặc sân thượng.' });
      return false;
    }
    if (isLandingOccupied(stop, p.id, this.players.values())) {
      p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'occupied', msg: 'Sàn nghỉ đang có người' });
      return false;
    }
    const wantCrouch = !!(stop.crouchOnExit || (m && m.crouch));
    if (this.map.insideWall(stop.exitPos[0], stop.exitPos[1], stop.exitPos[2], wantCrouch)) {
      p.send({ t: 'ladder_res', action: 'exit', ok: false, reason: 'blocked', msg: 'Lối ra bị chắn' });
      return false;
    }
    p.ladderId = null;
    p.x = stop.exitPos[0];
    p.y = stop.exitPos[1];
    p.z = stop.exitPos[2];
    if (typeof stop.exitYaw === 'number') p.yaw = stop.exitYaw;
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.crouch = wantCrouch;
    p.airborne = false;
    p.riseSince = 0;
    p.budget = 3.5;
    p.send({
      t: 'ladder_res',
      action: 'exit',
      ok: true,
      id: ladder.id,
      floorId: stop.floorId,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      crouch: wantCrouch ? 1 : 0,
    });
    return true;
  }

  handleLadderDetach(p) {
    if (!p || !p.ladderId) return false;
    const ladder = getLadderById(this.map.data, p.ladderId);
    if (!ladder) {
      p.ladderId = null;
      return true;
    }
    if (Math.abs(p.y - ladder.minY) > 0.9) {
      p.send({ t: 'correct', x: p.x, y: p.y, z: p.z });
      return false;
    }
    const fp = ladder.footPos || [ladder.climbX, ladder.minY, ladder.climbZ];
    p.ladderId = null;
    p.x = fp[0]; p.y = fp[1]; p.z = fp[2];
    p.vx = 0; p.vy = 0; p.vz = 0;
    p.airborne = false;
    p.riseSince = 0;
    return true;
  }

  broadcast(obj) {
    const str = JSON.stringify(obj);
    for (const p of this.players.values()) p.sendRaw(str);
  }

  info() {
    const m = this.match;
    return {
      t: 'room',
      pin: this.pin,
      host: this.hostId,
      phase: m.phase,
      round: m.round,
      scoreA: m.score.A,
      scoreB: m.score.B,
      settings: this.settings,
      mapLights: this.mapLightStates,
      mapDoors: this.mapDoorStates,
      mapBrokenDoors: this.mapBrokenDoors,
      mapDoorHealth: this.mapDoorHealth,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, team: p.team, k: p.kills, d: p.deaths, a: p.assists || 0,
        on: p.connected ? 1 : 0, alive: p.alive ? 1 : 0, bot: p.isBot ? 1 : 0, lvl: p.level,
        ready: p.ready ? 1 : 0, rtt: Math.round(p.rtt || 0), jitter: Math.round(p.jitter || 0), tier: p.ggTier || 0,
      })),
    };
  }

  sendInfo() {
    this.broadcast(this.info());
  }

  roundMsg(now) {
    const m = this.match;
    return {
      t: 'round',
      phase: m.phase,
      round: m.round,
      scoreA: m.score.A,
      scoreB: m.score.B,
      msLeft: Math.max(0, m.phaseEnd - now),
      winner: m.lastWinner,
      winReason: m.winReason || 'elim',
      matchWinner: m.matchWinner,
      toWin: this.settings.rounds,
      mode: this.settings.mode,
      tdmTarget: this.settings.tdmTarget,
      bombPlanted: this.objective && this.objective.isPlanted() ? 1 : 0,
      bombSite: (this.objective && this.objective.siteId) || '',
    };
  }

  broadcastRound(now = Date.now()) {
    this.broadcast(this.roundMsg(now));
  }

  sendSelf(p) {
    const ammo = {};
    for (const id of Object.keys(WEAPONS)) ammo[id] = [p.ammo[id].mag, p.ammo[id].reserve];
    p.send({
      t: 'self', hp: p.hp, alive: p.alive ? 1 : 0, weapon: p.weapon, reloading: p.reloadEnd ? 1 : 0, ammo,
      money: p.money, armor: p.armor, owned: p.owned, nades: [p.nades.frag, p.nades.smoke],
      hasBomb: p.hasBomb ? 1 : 0, hasKit: p.hasKit ? 1 : 0,
      bombAction: p.bombAction || '', bombProgress: p.bombProgress || 0,
      tier: p.ggTier || 0, rtt: Math.round(p.rtt || 0), jitter: Math.round(p.jitter || 0),
    });
  }

  broadcastSnapshot(now) {
    const list = [];
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      list.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), p.hp, WEAPONS[p.weapon].slot, p.crouch ? 1 : 0, p.airborne ? 1 : 0, p.flashlight ? 1 : 0]);
    }
    const msg = { t: 'snap', ts: now, p: list };
    if (this.grenades.length) msg.g = this.grenades.map((g) => [g.id, g.kind === 'smoke' ? 1 : 0, r2(g.x), r2(g.y), r2(g.z)]);
    const bomb = this.objective ? this.objective.serialize(now) : null;
    if (bomb) msg.bomb = bomb;
    this.broadcast(msg);
  }

  update(now) {
    lift.update(this, now);
    for (const p of this.players.values()) {
      if (p.reloadEnd && now >= p.reloadEnd) finishReload(this, p);
      if (!p.connected && now - p.disconnectedAt > C.RECONNECT_GRACE_MS) this.removePlayer(p.id, now);
      else if (p.connected && !p.isBot && now - p.lastPingAt >= C.PING_EVERY_MS) {
        p.lastPingAt = now;
        p.send({ t: 'sp', ts: now });
      }
    }
    updateBots(this, now);
    if (this.objective) this.objective.update(now);
    this.match.update(now);
    if (this.match.phase !== 'lobby' && this.match.phase !== 'freeze') {
      updateGrenades(this, now, C.TICK_MS / 1000, applyDamage, FRAG_WEAPON);
    }
    for (const p of this.players.values()) if (p.alive) p.pushHistory(now);
    if (this.match.phase !== 'lobby') this.broadcastSnapshot(now);
  }
}

module.exports = { Room, VALID_MODES };
