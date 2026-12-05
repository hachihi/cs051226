'use strict';
const lift = require('../game/lift');
const C = require('../config');
const { Player } = require('../rooms/player');
const { cleanName, cleanPin } = require('../security/validate');
const { applyPose } = require('../game/movement');
const { handleShoot, startReload, switchWeapon, buy, handleThrow } = require('../combat/combat');
const { WEAPONS, GEAR } = require('../combat/weapons');
const { listMaps } = require('../game/map');
const { audit } = require('../security/audit');

function sendRaw(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function err(ws, msg, code) {
  sendRaw(ws, { t: 'err', msg, code: code || '' });
}

function joinedMsg(room, p) {
  return {
    t: 'joined', id: p.id, token: p.token, pin: room.pin,
    host: room.hostId === p.id ? 1 : 0, weapons: WEAPONS, gear: GEAR, settings: room.settings, maps: listMaps(), interpMs: C.INTERP_DELAY_MS, mapLights: room.mapLightStates,
  };
}

function joinOk(conn, room, p) {
  conn.player = p;
  conn.room = room;
  p.send(joinedMsg(room, p));
  room.sendInfo();
}

function dispatch(conn, m, now, mgr) {
  const { ws } = conn;
  const p = conn.player;
  const room = conn.room;

  switch (m.t) {
    case 'ping':
      sendRaw(ws, { t: 'pong', ts: m.ts });
      return;

    case 'list_rooms':
      sendRaw(ws, { t: 'rooms', list: mgr.listPublicRooms() });
      return;

    case 'create': {
      if (p) return err(ws, 'Bạn đang ở trong một phòng.');
      const name = cleanName(m.name);
      if (!name) return err(ws, 'Nickname cần 2–14 ký tự (chữ, số, khoảng trắng).');
      const r = mgr.createRoom();
      if (!r) return err(ws, 'Server đang đầy phòng, hãy thử lại sau.');
      if (typeof m.password === 'string' && m.password.trim()) r.setPassword(m.password);
      if (typeof m.region === 'string') r.settings.region = m.region.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || r.settings.region;
      const np = new Player(mgr.nextId(), name, ws);
      r.addPlayer(np);
      return joinOk(conn, r, np);
    }

    case 'quick_match': {
      if (p) return err(ws, 'Bạn đang ở trong một phòng.');
      const name = cleanName(m.name);
      if (!name) return err(ws, 'Nickname cần 2–14 ký tự (chữ, số, khoảng trắng).');
      let r = mgr.findQuickRoom(typeof m.mode === 'string' ? m.mode : '', typeof m.region === 'string' ? m.region : '');
      if (!r) {
        r = mgr.createRoom();
        if (!r) return err(ws, 'Server đang đầy phòng, hãy thử lại sau.');
        if (typeof m.mode === 'string' && ['competitive', 'casual', 'tdm', 'gungame'].includes(m.mode)) r.settings.mode = m.mode;
        if (typeof m.region === 'string') r.settings.region = m.region.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || r.settings.region;
      }
      if (r.nameTaken(name)) return err(ws, 'Nickname đã có người dùng trong phòng.');
      const np = new Player(mgr.nextId(), name, ws);
      if (!r.addPlayer(np)) return err(ws, 'Phòng đã đầy (tối đa 10 người).');
      return joinOk(conn, r, np);
    }

    case 'join': {
      if (p) return err(ws, 'Bạn đang ở trong một phòng.');
      const name = cleanName(m.name);
      if (!name) return err(ws, 'Nickname cần 2–14 ký tự (chữ, số, khoảng trắng).');
      const pin = cleanPin(m.pin);
      const r = pin && mgr.get(pin);
      if (!r) return err(ws, 'Không tìm thấy phòng với mã PIN này.');
      if (!r.verifyPassword(m.password)) {
        audit.record('bad_auth', { pin });
        return err(ws, 'Mật khẩu phòng không chính xác.', 'bad_password');
      }
      if (r.nameTaken(name)) return err(ws, 'Nickname đã có người dùng trong phòng.');
      const np = new Player(mgr.nextId(), name, ws);
      if (!r.addPlayer(np)) return err(ws, 'Phòng đã đầy (tối đa 10 người).');
      return joinOk(conn, r, np);
    }

    case 'rejoin': {
      if (p) return;
      const pin = cleanPin(m.pin);
      const r = pin && mgr.get(pin);
      const found = r && r.findByToken(m.token);
      if (!found) return err(ws, 'Không thể vào lại phòng cũ (server có thể đã khởi động lại).', 'norejoin');
      found.attach(ws);
      conn.player = found;
      conn.room = r;
      found.send(joinedMsg(r, found));
      r.sendInfo();
      if (r.match.running) {
        found.send(r.roundMsg(now));
        r.sendSelf(found);
      }
      return;
    }

    default:
      break;
  }

  if (!p || !room) return;

  switch (m.t) {
    case 'sq': {
      const rawRtt = typeof m.ts === 'number' ? now - m.ts : -1;
      if (rawRtt >= 0 && rawRtt < 5000) {
        const clamped = Math.min(rawRtt, 1000);
        const diff = Math.abs(clamped - p.rtt);
        p.jitter = p.jitter * 0.75 + diff * 0.25;
        p.rtt = p.rtt * 0.7 + clamped * 0.3;
      }
      break;
    }

    case 'team':
      if (!room.switchTeam(p, m.team)) err(ws, 'Không thể đổi đội lúc này.');
      break;

    case 'ready':
      room.toggleReady(p);
      break;

    case 'balance': {
      const e = room.balanceTeams(p);
      if (e) err(ws, e);
      break;
    }

    case 'vote_map': {
      const e = room.voteMap(p, m.map);
      if (e) err(ws, e);
      break;
    }

    case 'vote_kick': {
      const e = room.voteKick(p, m.id);
      if (e) err(ws, e);
      break;
    }

    case 'kick': {
      const e = room.hostKick(p, m.id);
      if (e) err(ws, e);
      break;
    }

    case 'start':
      if (room.hostId !== p.id) return err(ws, 'Chỉ chủ phòng mới bắt đầu được trận.');
      room.match.start(now);
      break;

    case 'move':
      applyPose(room, p, m, now);
      break;

    case 'shoot':
      applyPose(room, p, m, now);
      handleShoot(room, p, now);
      break;

    case 'reload':
      startReload(room, p, now);
      break;

    case 'weapon':
      if (typeof m.w === 'string') switchWeapon(room, p, m.w, now);
      break;

    case 'maplight':
      if (!room.toggleMapLight(p, m.id)) err(ws, 'Hãy đứng sát công tắc đèn trong phòng để bật/tắt đèn.');
      break;

    case 'mapdoor':
      if (!room.toggleMapDoor(p, m.id)) err(ws, 'Hãy đứng gần cửa gỗ trong biệt thự để mở hoặc đóng cửa.');
      break;

    case 'lift_use':
      lift.request(room, p, now);
      break;

    case 'ladder_attach':
      room.handleLadderAttach(p, m.id);
      break;

    case 'ladder_exit':
      room.handleLadderExit(p, m);
      break;

    case 'ladder_detach':
      room.handleLadderDetach(p);
      break;

    case 'scope':
      p.scoped = !!(m.on && p.alive && WEAPONS[p.weapon] && (WEAPONS[p.weapon].scope || WEAPONS[p.weapon].ads) && !p.reloadEnd);
      break;

    case 'buy': {
      const e = typeof m.item === 'string' ? buy(room, p, m.item, now) : 'Vật phẩm không hợp lệ.';
      if (e) p.send({ t: 'buyerr', msg: e });
      break;
    }

    case 'throw':
      applyPose(room, p, m, now);
      handleThrow(room, p, m.kind, now);
      break;

    case 'bomb_action': {
      if (typeof m.action !== 'string' || !room.objective) break;
      if (m.action === 'stop') {
        room.objective.stopAction(p, now);
      } else {
        const e = room.objective.startAction(p, m.action, now);
        if (e) {
          audit.record('bad_bomb', { pid: p.id, action: m.action });
          err(ws, e);
        }
      }
      break;
    }

    case 'addbot': {
      const e = room.addBot(p, m.team, m.level);
      if (e) err(ws, e);
      break;
    }

    case 'removebot': {
      const e = room.removeBot(p, m.id);
      if (e) err(ws, e);
      break;
    }

    case 'moveto': {
      const e = room.moveMember(p, m.id, m.team);
      if (e) err(ws, e);
      break;
    }

    case 'settings': {
      const e = room.setSettings(p, m);
      if (e) err(ws, e);
      break;
    }

    case 'leave':
      conn.player = null;
      conn.room = null;
      room.removePlayer(p.id, now);
      break;

    default:
      break;
  }
}

function handleConnection(ws, mgr) {
  const conn = { ws, player: null, room: null, count: 0, windowStart: Date.now() };

  ws.on('message', (raw, isBinary) => {
    if (isBinary) return;
    const now = Date.now();
    if (now - conn.windowStart >= 1000) {
      conn.windowStart = now;
      conn.count = 0;
    }
    if (++conn.count > C.MAX_MSG_PER_SEC) {
      audit.record('rate_limit', { pid: conn.player ? conn.player.id : 0 });
      return;
    }

    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!m || typeof m.t !== 'string') return;
    try {
      dispatch(conn, m, now, mgr);
    } catch (e) {
      console.error('[AHIHI] Lỗi xử lý tin nhắn', m.t, e);
    }
  });

  ws.on('close', () => {
    const p = conn.player;
    const room = conn.room;
    if (!p || !room || p.ws !== ws) return;
    const now = Date.now();
    if (room.objective) room.objective.dropBomb(p, now, false);
    p.connected = false;
    p.disconnectedAt = now;
    p.alive = false;
    room.sendInfo();
    room.match.checkElimination(now);
  });

  ws.on('error', () => {});
}

module.exports = { handleConnection };
