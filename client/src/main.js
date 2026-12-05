import { NetClient, fetchRooms, fetchProfile, recordMatchApi, fetchMapData } from './net';
import { sound } from './audio';
import { ViewModel } from './weapons';
import { drawRadar } from './radar';
import { World3D } from './world';

const $ = (id) => document.getElementById(id);

const screens = {
  menu: $('menu-screen'),
  lobby: $('lobby-screen'),
  game: $('game-screen'),
};

function showScreen(name) {
  for (const [k, el] of Object.entries(screens)) {
    el.classList.toggle('active', k === name);
  }
}

function toast(msg, isErr = false) {
  const wrap = $('toast-wrap');
  const div = document.createElement('div');
  div.className = `toast${isErr ? ' err' : ''}`;
  div.textContent = msg;
  wrap.appendChild(div);
  setTimeout(() => div.remove(), 3200);
}

function getClientKey() {
  let k = localStorage.getItem('ahihi.profileKey');
  if (!k) {
    k = 'p_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem('ahihi.profileKey', k);
  }
  return k;
}

const net = new NetClient();
const world = new World3D($('game-canvas'));
const viewModel = new ViewModel(world.camera);

const state = {
  profileKey: getClientKey(),
  myId: 0,
  token: '',
  pin: '',
  hostId: 0,
  weapons: {},
  gear: {},
  maps: [],
  loadedMapId: '',
  mapData: null,
  room: null,
  round: { phase: 'lobby', round: 0, scoreA: 0, scoreB: 0, msLeft: 0, mode: 'competitive', toWin: 8 },
  self: {
    hp: 100, alive: false, weapon: 'pistol', reloading: false, ammo: {},
    money: 800, armor: 0, owned: ['pistol', 'knife'], nades: [0, 0],
    hasBomb: false, hasKit: false, bombAction: '', bombProgress: 0, rtt: 0,
  },
  players: new Map(),
  grenades: [],
  bomb: null,
  spotted: new Map(),
  quickLaunch: null,
  sensitivity: Number(localStorage.getItem('ahihi.sens') || '1.0') || 1.0,
  showPerf: false,
  buyOpen: false,
  pauseOpen: false,
  tabOpen: false,
  // Local player physics
  pos: { x: 0, y: 0, z: 0 },
  vel: { x: 0, y: 0, z: 0 },
  yaw: 0,
  pitch: 0,
  crouch: false,
  grounded: true,
  flashlight: false,
  scoped: false,
  ladderId: null,
  holdingNade: null, // 'frag' | 'smoke' | null
  plantingHeld: false,
  firing: false,
  nextClientShot: 0,
  lastMoveSent: 0,
  stepAccum: 0,
  matchStats: { kills: 0, deaths: 0, assists: 0, headshots: 0, shotsFired: 0, shotsHit: 0, damageDealt: 0 },
  matchRecordedForRound: false,
};

const keys = new Set();

// ---------------- PROFILE & MENU ----------------
async function refreshProfile() {
  try {
    const name = ($('input-name').value || '').trim() || 'Chiến binh';
    const data = await fetchProfile(state.profileKey, name);
    if (data && data.profile) {
      const p = data.profile;
      $('prof-level').textContent = String(p.level || 1);
      $('prof-name-display').textContent = p.name || name;
      const kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : (p.kills || 0).toFixed(2);
      $('prof-stats-line').textContent = `${p.matches || 0} trận · ${p.wins || 0} thắng · K/D ${kd}`;
    }
  } catch {
    // ignore offline error
  }
}

async function refreshRoomsList() {
  const box = $('rooms-list');
  try {
    const data = await fetchRooms();
    const list = (data && data.rooms) || [];
    if (!list.length) {
      box.innerHTML = '<div class="empty-hint">Chưa có phòng công khai nào. Hãy tạo phòng hoặc bấm Chơi nhanh!</div>';
      return;
    }
    box.innerHTML = '';
    for (const r of list) {
      const row = document.createElement('div');
      row.className = 'room-row';
      row.innerHTML = `
        <div>
          <strong>PIN ${r.pin}</strong> · ${r.map} · <span class="meta">${r.mode.toUpperCase()}</span>
          <div class="meta">${r.humans} người · ${r.bots} bot · ${r.phase}${r.hasPassword ? ' · 🔒' : ''}</div>
        </div>
        <button class="btn btn-sm btn-primary">Vào</button>
      `;
      row.querySelector('button').onclick = () => {
        const name = ($('input-name').value || '').trim() || 'Chiến binh';
        net.send({ t: 'join', name, pin: r.pin, password: $('input-join-pw').value || '' });
      };
      box.appendChild(row);
    }
  } catch {
    box.innerHTML = '<div class="empty-hint">Không tải được danh sách phòng.</div>';
  }
}

// ---------------- MENU EVENTS ----------------
function playerName() {
  const raw = ($('input-name').value || '').trim();
  const clean = raw.length >= 2 ? raw.slice(0, 14) : 'Chiến binh';
  localStorage.setItem('ahihi.name', clean);
  return clean;
}

const savedName = localStorage.getItem('ahihi.name');
if (savedName) $('input-name').value = savedName;

function launchQuickBots(botsA, botsB) {
  state.quickLaunch = {
    map: $('quick-map').value || 'pho_cong_nghe',
    mode: $('quick-mode').value || 'competitive',
    botsA,
    botsB,
  };
  net.send({ t: 'create', name: playerName() });
}

$('btn-play-1v1').onclick = () => launchQuickBots(0, 1);
$('btn-play-5v5').onclick = () => launchQuickBots(4, 5);
$('btn-play-solo').onclick = () => launchQuickBots(0, 0);

$('btn-create-room').onclick = () => {
  state.quickLaunch = null;
  net.send({ t: 'create', name: playerName(), password: $('input-create-pw').value || '' });
};

$('btn-join-pin').onclick = () => {
  state.quickLaunch = null;
  net.send({
    t: 'join',
    name: playerName(),
    pin: ($('input-pin').value || '').trim(),
    password: $('input-join-pw').value || '',
  });
};

$('btn-quick-match').onclick = () => {
  state.quickLaunch = null;
  net.send({ t: 'quick_match', name: playerName(), mode: $('quick-mode').value || 'competitive' });
};

$('btn-refresh-rooms').onclick = () => refreshRoomsList();

// ---------------- LOBBY EVENTS ----------------
$('btn-ready').onclick = () => net.send({ t: 'ready' });
$('btn-start-match').onclick = () => net.send({ t: 'start' });
$('btn-leave-lobby').onclick = () => leaveToMenu();
$('btn-join-a').onclick = () => net.send({ t: 'team', team: 'A' });
$('btn-join-b').onclick = () => net.send({ t: 'team', team: 'B' });
$('btn-balance').onclick = () => net.send({ t: 'balance' });
$('btn-add-bot-a').onclick = () => net.send({ t: 'addbot', team: 'A', level: Number($('bot-lvl-a').value) || 2 });
$('btn-add-bot-b').onclick = () => net.send({ t: 'addbot', team: 'B', level: Number($('bot-lvl-b').value) || 2 });
$('btn-vote-map').onclick = () => net.send({ t: 'vote_map', map: $('lobby-map').value });

$('btn-apply-settings').onclick = () => {
  net.send({
    t: 'settings',
    map: $('lobby-map').value,
    mode: $('lobby-mode').value,
    rounds: Number($('lobby-rounds').value) || 8,
    roundSec: Number($('lobby-roundsec').value) || 180,
    economy: $('lobby-economy').checked,
  });
};

$('lobby-map').onchange = () => {
  const m = state.maps.find((x) => x.id === $('lobby-map').value);
  $('lobby-map-desc').textContent = m ? m.desc : '';
  if (state.hostId === state.myId) {
    net.send({ t: 'settings', map: $('lobby-map').value });
  }
};

function leaveToMenu() {
  if (document.pointerLockElement) document.exitPointerLock();
  net.send({ t: 'leave' });
  state.pin = '';
  state.room = null;
  state.pauseOpen = false;
  state.buyOpen = false;
  $('pause-modal').classList.add('hidden');
  $('buy-modal').classList.add('hidden');
  showScreen('menu');
  refreshRoomsList();
  refreshProfile();
}

// ---------------- MAP LOADING ----------------
async function ensureMapLoaded(mapId) {
  if (!mapId || (state.loadedMapId === mapId && state.mapData)) return;
  state.loadedMapId = mapId;
  try {
    const data = await fetchMapData(mapId);
    state.mapData = data;
    world.loadMap(data);
    applyRoomEnvironment();
  } catch (err) {
    toast(err.message || 'Lỗi tải bản đồ', true);
  }
}

function applyRoomEnvironment() {
  if (!state.room) return;
  for (const [id, on] of Object.entries(state.room.mapLights || {})) {
    world.setRoomLight(id, !!on);
  }
  const broken = state.room.mapBrokenDoors || {};
  const openMap = state.room.mapDoors || {};
  for (const id of world.doors.keys()) {
    world.setDoorState(id, !!openMap[id], !!broken[id]);
  }
}

// ---------------- BUY MENU ----------------
function renderBuyMenu() {
  const grid = $('buy-grid');
  grid.innerHTML = '';
  $('buy-money-val').textContent = `$${state.self.money}`;

  const entries = [
    ...Object.values(state.weapons).filter((w) => w.price > 0),
    ...Object.values(state.gear),
  ];

  entries.forEach((item, idx) => {
    const btn = document.createElement('button');
    const owned = state.self.owned.includes(item.id) || (item.id === 'armor' && state.self.armor >= 100) || (item.id === 'kit' && state.self.hasKit);
    btn.className = `buy-item${owned ? ' owned' : ''}`;
    const hotkey = idx < 9 ? `[${idx + 1}] ` : '';
    btn.innerHTML = `
      <div class="b-name">${hotkey}${item.name}</div>
      <div class="b-price">$${item.price}</div>
      <div class="b-meta">${item.damage ? `ST ${item.damage} · Băng ${item.mag}` : 'Trang bị hỗ trợ'}</div>
    `;
    btn.onclick = () => net.send({ t: 'buy', item: item.id });
    grid.appendChild(btn);
  });
}

function toggleBuyMenu(force) {
  const next = force !== undefined ? force : !state.buyOpen;
  if (next) {
    if (state.room && state.room.settings && !state.room.settings.economy) {
      toast('Phòng đang tắt chế độ mua đồ.');
      return;
    }
    if (!state.self.alive) {
      toast('Bạn đã bị hạ, không mua được.');
      return;
    }
    state.buyOpen = true;
    renderBuyMenu();
    $('buy-modal').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    state.buyOpen = false;
    $('buy-modal').classList.add('hidden');
  }
}

$('btn-close-buy').onclick = () => toggleBuyMenu(false);

// ---------------- PAUSE MODAL ----------------
function togglePause(force) {
  const next = force !== undefined ? force : !state.pauseOpen;
  state.pauseOpen = next;
  $('pause-modal').classList.toggle('hidden', !next);
  if (next && document.pointerLockElement) document.exitPointerLock();
}

$('btn-resume').onclick = () => {
  togglePause(false);
  $('game-canvas').requestPointerLock?.();
};
$('btn-confirm-leave').onclick = () => leaveToMenu();

$('input-sens').value = String(state.sensitivity);
$('sens-val').textContent = state.sensitivity.toFixed(1);
$('input-sens').oninput = () => {
  state.sensitivity = Number($('input-sens').value) || 1.0;
  $('sens-val').textContent = state.sensitivity.toFixed(1);
  localStorage.setItem('ahihi.sens', String(state.sensitivity));
};

// ---------------- LOBBY RENDERING ----------------
function renderLobby() {
  const r = state.room;
  if (!r) return;
  const isHost = r.host === state.myId;
  $('lobby-pin').textContent = r.pin;
  const mapObj = state.maps.find((m) => m.id === r.settings.map);
  $('lobby-map-label').textContent = `${mapObj ? mapObj.name : r.settings.map} · ${r.settings.mode.toUpperCase()}`;

  $('btn-start-match').classList.toggle('hidden', !isHost);
  $('host-bot-a').classList.toggle('hidden', !isHost);
  $('host-bot-b').classList.toggle('hidden', !isHost);
  $('host-extra-btns').classList.toggle('hidden', !isHost);

  $('lobby-map').value = r.settings.map;
  $('lobby-mode').value = r.settings.mode;
  $('lobby-rounds').value = String(r.settings.rounds);
  $('lobby-roundsec').value = String(r.settings.roundSec);
  $('lobby-economy').checked = !!r.settings.economy;
  $('lobby-map-desc').textContent = mapObj ? mapObj.desc : '';

  const listA = $('team-a-list');
  const listB = $('team-b-list');
  listA.innerHTML = '';
  listB.innerHTML = '';

  for (const p of r.players) {
    const item = document.createElement('div');
    item.className = 'roster-item';
    const hostTag = p.id === r.host ? '<span class="badge-host">CHỦ PHÒNG</span>' : '';
    const readyTag = p.ready ? '<span class="badge-ready">SẴN SÀNG</span>' : '<span style="color:#64748b;font-size:11px">Chờ</span>';
    const botTag = p.bot ? ` <span style="color:#94a3b8;font-size:11px">(Lv.${p.lvl})</span>` : '';
    const removeBtn = isHost && p.id !== state.myId
      ? `<button class="btn btn-sm btn-danger" style="padding:2px 7px;margin-left:8px">×</button>`
      : '';
    item.innerHTML = `
      <div>${p.name}${botTag}${hostTag}</div>
      <div>${readyTag}${removeBtn}</div>
    `;
    const btn = item.querySelector('button');
    if (btn) {
      btn.onclick = () => net.send({ t: p.bot ? 'removebot' : 'kick', id: p.id });
    }
    if (p.team === 'A') listA.appendChild(item);
    else listB.appendChild(item);
  }
}

// ---------------- WEBSOCKET HANDLERS ----------------
net.on('joined', async (msg) => {
  state.myId = msg.id;
  state.token = msg.token;
  state.pin = msg.pin;
  state.weapons = msg.weapons || {};
  state.gear = msg.gear || {};
  state.maps = msg.maps || [];
  $('map-count').textContent = String(state.maps.length);

  // Populate map dropdowns
  for (const selId of ['lobby-map', 'quick-map']) {
    const sel = $(selId);
    const prev = sel.value;
    sel.innerHTML = '';
    for (const m of state.maps) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      sel.appendChild(opt);
    }
    if (prev && state.maps.some((m) => m.id === prev)) sel.value = prev;
  }

  await ensureMapLoaded(msg.settings.map);

  if (state.quickLaunch) {
    const ql = state.quickLaunch;
    state.quickLaunch = null;
    net.send({ t: 'settings', map: ql.map, mode: ql.mode });
    for (let i = 0; i < ql.botsA; i++) net.send({ t: 'addbot', team: 'A', level: 2 });
    for (let i = 0; i < ql.botsB; i++) net.send({ t: 'addbot', team: 'B', level: 2 });
    setTimeout(() => net.send({ t: 'start' }), 150);
  } else {
    showScreen('lobby');
  }
});

net.on('room', async (msg) => {
  state.room = msg;
  state.hostId = msg.host;
  for (const pl of msg.players) {
    const existing = state.players.get(pl.id) || {};
    state.players.set(pl.id, { ...existing, ...pl, alive: !!pl.alive });
  }
  const activeIds = new Set(msg.players.map((p) => p.id));
  for (const id of state.players.keys()) {
    if (!activeIds.has(id)) state.players.delete(id);
  }

  if (msg.settings && msg.settings.map !== state.loadedMapId) {
    await ensureMapLoaded(msg.settings.map);
  }
  applyRoomEnvironment();

  if (msg.phase === 'lobby') {
    if (document.pointerLockElement) document.exitPointerLock();
    showScreen('lobby');
    renderLobby();
  } else {
    showScreen('game');
    renderScoreboard();
  }
});

net.on('round', (msg) => {
  state.round = msg;
  state.roundSyncedAt = performance.now();
  if (msg.phase === 'freeze') {
    state.matchRecordedForRound = false;
    state.scoped = false;
    state.holdingNade = null;
    showBanner(`VÒNG ${msg.round}`, 'Giai đoạn mua đồ [B] — Chuẩn bị xuất phát', 2500);
  } else if (msg.phase === 'live') {
    showBanner('CHIẾN ĐẤU!', '', 1200);
  } else if (msg.phase === 'roundEnd') {
    const winTxt = msg.winner ? `PHE ${msg.winner} THẮNG VÒNG` : 'HÒA VÒNG';
    const reasonMap = { elim: 'Tiêu diệt toàn bộ đối thủ', exploded: 'Bom C4 đã phát nổ', defused: 'Đã gỡ bom C4', time: 'Hết giờ', tdm_target: 'Đạt mục tiêu hạ gục', gungame: 'Hoàn thành Gun Game' };
    showBanner(winTxt, reasonMap[msg.winReason] || '', 4200);
  } else if (msg.phase === 'matchEnd') {
    const winTxt = msg.matchWinner ? `PHE ${msg.matchWinner} CHIẾN THẮNG TRẬN!` : 'TRẬN ĐẤU KẾT THÚC';
    showBanner(winTxt, 'Quay về phòng chờ sau giây lát...', 8000);
    if (!state.matchRecordedForRound) {
      state.matchRecordedForRound = true;
      const me = state.players.get(state.myId);
      if (me) {
        recordMatchApi({
          id: state.profileKey,
          name: me.name,
          won: msg.matchWinner === me.team,
          kills: me.k || 0,
          deaths: me.d || 0,
          assists: me.a || 0,
          headshots: state.matchStats.headshots,
          mode: msg.mode,
          map: state.loadedMapId,
          scoreA: msg.scoreA,
          scoreB: msg.scoreB,
        }).catch(() => {});
      }
    }
  }
});

net.on('spawn', (msg) => {
  state.pos = { x: msg.x, y: msg.y, z: msg.z };
  state.vel = { x: 0, y: 0, z: 0 };
  state.yaw = msg.yaw || 0;
  state.pitch = 0;
  state.ladderId = null;
  state.crouch = false;
  state.scoped = false;
});

net.on('self', (msg) => {
  state.self = {
    ...state.self,
    ...msg,
    alive: !!msg.alive,
    reloading: !!msg.reloading,
    hasBomb: !!msg.hasBomb,
    hasKit: !!msg.hasKit,
  };
  viewModel.setWeapon(msg.weapon);
  if (state.buyOpen) renderBuyMenu();
  if (!state.self.alive) {
    state.scoped = false;
    state.holdingNade = null;
  }
  updateHud();
});

net.on('snap', (msg) => {
  const seen = new Set();
  for (const row of msg.p || []) {
    const [id, x, y, z, yaw, pitch, hp, slot, crouch, airborne, fl] = row;
    seen.add(id);
    const prev = state.players.get(id) || { id };
    state.players.set(id, {
      ...prev, id, x, y, z, yaw, pitch, hp, slot,
      crouch: !!crouch, airborne: !!airborne, flashlight: !!fl, alive: true,
    });
  }
  for (const p of state.players.values()) {
    if (!seen.has(p.id)) p.alive = false;
  }
  state.grenades = msg.g || [];
  state.bomb = msg.bomb || null;
});

net.on('shot', (msg) => {
  const me = state.pos;
  const dist = Math.hypot(msg.from[0] - me.x, msg.from[1] - me.y, msg.from[2] - me.z);
  if (msg.id !== state.myId) {
    sound.playShot(msg.w, dist);
    state.spotted.set(msg.id, performance.now());
  }
  if (msg.w !== 'knife') {
    world.addTracer(msg.from, msg.to, !!msg.wb);
  }
});

net.on('hit', (msg) => {
  sound.playHit(!!msg.head);
  state.matchStats.shotsHit++;
  state.matchStats.damageDealt += msg.dmg || 0;
  if (msg.head && msg.kill) state.matchStats.headshots++;
  $('hitmarker').classList.remove('hidden');
  clearTimeout(state.hitTimer);
  state.hitTimer = setTimeout(() => $('hitmarker').classList.add('hidden'), 120);
});

net.on('hurt', () => {
  const vig = $('damage-vignette');
  vig.style.opacity = '1';
  clearTimeout(state.vigTimer);
  state.vigTimer = setTimeout(() => { vig.style.opacity = '0'; }, 240);
});

net.on('kill', (msg) => {
  const k = state.players.get(msg.k);
  const v = state.players.get(msg.v);
  const wName = (state.weapons[msg.w] && state.weapons[msg.w].name) || msg.w;
  const feed = $('kill-feed');
  const item = document.createElement('div');
  item.className = 'kill-item';
  item.innerHTML = `<span style="color:${k && k.team === 'A' ? '#f59e0b' : '#38bdf8'}">${k ? k.name : '?'}</span> <b>[${wName}${msg.head ? ' ★' : ''}]</b> <span style="color:${v && v.team === 'A' ? '#f59e0b' : '#38bdf8'}">${v ? v.name : '?'}</span>`;
  feed.prepend(item);
  while (feed.children.length > 5) feed.lastChild.remove();
  setTimeout(() => item.remove(), 5500);
});

net.on('boom', (msg) => {
  const d = Math.hypot(msg.p[0] - state.pos.x, msg.p[1] - state.pos.y, msg.p[2] - state.pos.z);
  sound.playBoom(d);
  world.spawnExplosion(msg.p, msg.kind === 'c4');
});

net.on('smoke', (msg) => {
  world.spawnSmoke(msg.p, msg.ms || 18000);
});

net.on('correct', (msg) => {
  state.pos.x = msg.x;
  state.pos.y = msg.y;
  state.pos.z = msg.z;
  state.vel = { x: 0, y: 0, z: 0 };
});

net.on('maplight', (msg) => world.setRoomLight(msg.id, !!msg.on));
net.on('mapdoor', (msg) => world.setDoorState(msg.id, !!msg.open, !!msg.broken));
net.on('lift_res', (msg) => {
  if (msg.arrived) {
    state.pos.x = msg.x;
    state.pos.y = msg.y;
    state.pos.z = msg.z;
    state.vel = { x: 0, y: 0, z: 0 };
  }
  if (msg.msg) toast(msg.msg);
});
net.on('ladder_res', (msg) => {
  if (msg.action === 'attach' && msg.ok) {
    state.ladderId = msg.id;
    state.pos.x = msg.x; state.pos.y = msg.y; state.pos.z = msg.z;
    state.vel = { x: 0, y: 0, z: 0 };
  } else if (msg.action === 'exit' && msg.ok) {
    state.ladderId = null;
    state.pos.x = msg.x; state.pos.y = msg.y; state.pos.z = msg.z;
    if (typeof msg.yaw === 'number') state.yaw = msg.yaw;
    state.crouch = !!msg.crouch;
    state.vel = { x: 0, y: 0, z: 0 };
  } else if (msg.msg) {
    toast(msg.msg);
  }
});

net.on('bomb_event', (msg) => {
  if (msg.kind === 'planted') {
    sound.playBeep(1400);
    toast(`C4 đã được đặt tại khu ${msg.site}!`);
  } else if (msg.kind === 'defused') {
    sound.playBeep(880);
    toast('C4 đã được gỡ thành công!');
  }
});

net.on('bought', (msg) => {
  toast(`Đã mua: ${(state.weapons[msg.item] || state.gear[msg.item] || {}).name || msg.item}`);
});
net.on('buyerr', (msg) => toast(msg.msg, true));
net.on('notice', (msg) => toast(msg.msg));
net.on('err', (msg) => toast(msg.msg, true));
net.on('kicked', (msg) => {
  toast(msg.msg || 'Bạn đã bị mời khỏi phòng.', true);
  leaveToMenu();
});

let bannerTimer = null;
function showBanner(title, sub, ms = 2500) {
  const el = $('center-banner');
  $('banner-title').textContent = title;
  $('banner-sub').textContent = sub;
  el.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------------- HUD & SCOREBOARD ----------------
function renderScoreboard() {
  if (!state.room) return;
  $('sb-score-a').textContent = String(state.round.scoreA || 0);
  $('sb-score-b').textContent = String(state.round.scoreB || 0);
  $('sb-ping').textContent = `Ping: ${Math.round(state.self.rtt || 0)} ms`;
  const bodyA = $('sb-body-a');
  const bodyB = $('sb-body-b');
  bodyA.innerHTML = '';
  bodyB.innerHTML = '';
  for (const p of state.players.values()) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${p.name}${p.alive ? '' : ' (Hạ)'}</td><td>${p.k || 0}</td><td>${p.d || 0}</td><td>${p.a || 0}</td><td>${p.bot ? 'BOT' : (p.rtt || 0)}</td>`;
    if (p.team === 'A') bodyA.appendChild(tr);
    else bodyB.appendChild(tr);
  }
}

function updateHud() {
  const s = state.self;
  const r = state.round;
  $('hud-hp').textContent = String(Math.max(0, s.hp || 0));
  $('hud-armor').textContent = String(Math.max(0, s.armor || 0));
  $('hud-money').textContent = String(s.money || 0);
  $('hud-score-a').textContent = String(r.scoreA || 0);
  $('hud-score-b').textContent = String(r.scoreB || 0);

  const elapsed = state.roundSyncedAt ? performance.now() - state.roundSyncedAt : 0;
  const leftMs = Math.max(0, (r.msLeft || 0) - elapsed);
  const totalSec = Math.ceil(leftMs / 1000);
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  $('hud-timer').textContent = `${mm}:${ss}`;
  $('hud-phase').textContent = r.phase === 'freeze' ? `CHUẨN BỊ · V${r.round}` : `VÒNG ${r.round}`;

  const bombPlanted = state.bomb && state.bomb.st === 'planted';
  $('hud-bomb-banner').classList.toggle('hidden', !bombPlanted);
  if (bombPlanted) $('hud-bomb-site').textContent = state.bomb.site || 'A';

  const wDef = state.weapons[s.weapon] || { name: s.weapon };
  $('hud-weapon-name').textContent = wDef.name;
  const am = (s.ammo && s.ammo[s.weapon]) || [0, 0];
  $('hud-mag').textContent = wDef.cat === 'melee' ? '∞' : String(am[0]);
  $('hud-res').textContent = wDef.cat === 'melee' ? '' : String(am[1]);
  $('hud-reload-tag').classList.toggle('hidden', !s.reloading);

  $('hud-frag').textContent = `G: Lựu đạn (${(s.nades && s.nades[0]) || 0})`;
  $('hud-smoke').textContent = `H: Khói (${(s.nades && s.nades[1]) || 0})`;
  $('hud-c4').classList.toggle('hidden', !s.hasBomb);
  $('hud-kit').classList.toggle('hidden', !s.hasKit);

  const slotsEl = $('hud-slots');
  slotsEl.innerHTML = '';
  const owned = s.owned || [];
  const prim = owned.find((id) => state.weapons[id] && state.weapons[id].cat === 'primary');
  const sec = owned.find((id) => state.weapons[id] && state.weapons[id].cat === 'secondary');
  [
    ['1', prim],
    ['2', sec],
    ['3', owned.includes('knife') ? 'knife' : null],
  ].forEach(([num, id]) => {
    if (!id) return;
    const chip = document.createElement('span');
    chip.className = `slot-chip${s.weapon === id ? ' active' : ''}`;
    chip.textContent = `${num}: ${(state.weapons[id] && state.weapons[id].name) || id}`;
    slotsEl.appendChild(chip);
  });

  // Bomb plant/defuse progress
  const showProg = s.bombAction === 'plant' || s.bombAction === 'defuse';
  $('bomb-progress-wrap').classList.toggle('hidden', !showProg);
  if (showProg) {
    $('bomb-progress-label').textContent = s.bombAction === 'plant' ? 'Đang đặt bom C4...' : 'Đang gỡ bom C4...';
    $('bomb-progress-fill').style.width = `${Math.round((s.bombProgress || 0) * 100)}%`;
  }
}

// ---------------- INPUT & CONTROLS ----------------
function switchSlot(slotNum) {
  const owned = state.self.owned || [];
  const prim = owned.find((id) => state.weapons[id] && state.weapons[id].cat === 'primary');
  const sec = owned.find((id) => state.weapons[id] && state.weapons[id].cat === 'secondary');
  let target = null;
  if (slotNum === 1) target = prim || sec;
  else if (slotNum === 2) target = sec || prim;
  else if (slotNum === 3) target = 'knife';
  if (target && target !== state.self.weapon) {
    state.scoped = false;
    net.send({ t: 'weapon', w: target });
  }
}

function nearestInteractable() {
  if (!state.mapData || !state.self.alive) return null;
  const p = state.pos;
  // Check door
  for (const d of state.mapData.doors || []) {
    const broken = state.room && state.room.mapBrokenDoors && state.room.mapBrokenDoors[d.id];
    if (broken) continue;
    if (Math.hypot(p.x - d.p[0], p.z - d.p[2]) <= (d.radius || 2.2) && Math.abs(p.y - d.p[1]) < 2.6) {
      return { kind: 'door', id: d.id, label: '[E] Mở / Đóng cửa' };
    }
  }
  // Check lift
  if (state.mapData.lift) {
    const l = state.mapData.lift;
    if (Math.abs(p.x - l.x) <= 0.6 && Math.abs(p.z - l.z) <= 0.6) {
      return { kind: 'lift', label: '[E] Dùng thang máy' };
    }
  }
  // Check ladder
  if (state.ladderId) {
    return { kind: 'ladder_exit', label: '[E] Rời thang' };
  }
  for (const lad of state.mapData.ladders || []) {
    const vx = lad.visual ? lad.visual.x : lad.climbX;
    const vz = lad.visual ? lad.visual.z : lad.climbZ;
    if (Math.hypot(p.x - vx, p.z - vz) <= 1.8 && p.y >= lad.minY - 0.5 && p.y <= lad.maxY + 0.8) {
      return { kind: 'ladder_attach', id: lad.id, label: `[E] Bám ${lad.name || 'thang'}` };
    }
  }
  // Check room light switch
  for (const rl of state.mapData.roomLights || []) {
    const sw = rl.switch;
    if (Math.hypot(p.x - sw[0], p.z - sw[2]) <= (rl.radius || 2.2) && Math.abs((p.y + 1.2) - sw[1]) <= 2.4) {
      return { kind: 'light', id: rl.id, label: '[T] Bật / Tắt đèn phòng' };
    }
  }
  // Check bomb plant / defuse
  const me = state.players.get(state.myId);
  if (me && me.team === 'A' && state.self.hasBomb && state.round.phase === 'live') {
    for (const site of state.mapData.bombSites || []) {
      if (Math.hypot(p.x - site.x, p.z - site.z) <= (site.radius || 3.8)) {
        return { kind: 'plant', label: `Giữ [E] để đặt bom C4 tại khu ${site.id}` };
      }
    }
  }
  if (me && me.team === 'B' && state.bomb && state.bomb.st === 'planted') {
    if (Math.hypot(p.x - state.bomb.x, p.z - state.bomb.z) <= 2.4) {
      return { kind: 'defuse', label: 'Giữ [E] để gỡ bom C4' };
    }
  }
  return null;
}

$('game-canvas').addEventListener('click', () => {
  if (!state.buyOpen && !state.pauseOpen && screens.game.classList.contains('active')) {
    sound.ensure();
    $('game-canvas').requestPointerLock?.();
  }
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === $('game-canvas');
  $('click-to-play').classList.toggle('hidden', locked || state.buyOpen || state.pauseOpen);
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== $('game-canvas')) return;
  const wDef = state.weapons[state.self.weapon];
  const zoomMul = state.scoped && wDef && wDef.scope ? 0.32 : 1.0;
  const sens = 0.0022 * state.sensitivity * zoomMul;
  state.yaw -= e.movementX * sens;
  state.pitch = Math.max(-1.48, Math.min(1.48, state.pitch - e.movementY * sens));
});

document.addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== $('game-canvas')) return;
  if (e.button === 0) {
    if (state.holdingNade) return;
    state.firing = true;
    tryShoot();
  } else if (e.button === 2) {
    if (state.holdingNade) {
      state.holdingNade = null;
      return;
    }
    const w = state.weapons[state.self.weapon];
    if (w && (w.scope || w.ads) && state.self.alive && !state.self.reloading) {
      state.scoped = !state.scoped;
      net.send({ t: 'scope', on: state.scoped ? 1 : 0 });
    }
  }
});

document.addEventListener('mouseup', (e) => {
  if (e.button === 0) state.firing = false;
});

document.addEventListener('contextmenu', (e) => {
  if (screens.game.classList.contains('active')) e.preventDefault();
});

document.addEventListener('wheel', (e) => {
  if (document.pointerLockElement !== $('game-canvas')) return;
  const order = [1, 2, 3];
  const w = state.weapons[state.self.weapon];
  const cur = !w ? 1 : w.cat === 'primary' ? 1 : w.cat === 'secondary' ? 2 : 3;
  const idx = order.indexOf(cur);
  const next = order[(idx + (e.deltaY > 0 ? 1 : 2)) % 3];
  switchSlot(next);
});

window.addEventListener('keydown', (e) => {
  if (!screens.game.classList.contains('active')) return;

  if (e.code === 'Escape') {
    e.preventDefault();
    if (state.buyOpen) toggleBuyMenu(false);
    else togglePause();
    return;
  }

  if (e.code === 'KeyB') {
    e.preventDefault();
    if (!state.pauseOpen) toggleBuyMenu();
    return;
  }

  if (state.buyOpen && e.code.startsWith('Digit')) {
    const idx = Number(e.code.slice(5)) - 1;
    const items = [...Object.values(state.weapons).filter((w) => w.price > 0), ...Object.values(state.gear)];
    if (items[idx]) net.send({ t: 'buy', item: items[idx].id });
    return;
  }

  if (e.code === 'Tab') {
    e.preventDefault();
    state.tabOpen = true;
    renderScoreboard();
    $('scoreboard-modal').classList.remove('hidden');
    return;
  }

  if (e.code === 'F3') {
    e.preventDefault();
    state.showPerf = !state.showPerf;
    $('perf-overlay').classList.toggle('hidden', !state.showPerf);
    return;
  }

  if (state.buyOpen || state.pauseOpen) return;
  keys.add(e.code);

  if (e.code === 'Digit1') switchSlot(1);
  if (e.code === 'Digit2') switchSlot(2);
  if (e.code === 'Digit3') switchSlot(3);
  if (e.code === 'KeyR') {
    state.scoped = false;
    sound.playReload();
    net.send({ t: 'reload' });
  }
  if (e.code === 'KeyF') {
    state.flashlight = !state.flashlight;
    world.setFlashlight(state.flashlight);
  }
  if (e.code === 'KeyT') {
    const inter = nearestInteractable();
    if (inter && inter.kind === 'light') net.send({ t: 'maplight', id: inter.id });
  }
  if (e.code === 'KeyE') {
    const inter = nearestInteractable();
    if (inter) {
      if (inter.kind === 'door') net.send({ t: 'mapdoor', id: inter.id });
      else if (inter.kind === 'lift') net.send({ t: 'lift_use' });
      else if (inter.kind === 'ladder_attach') net.send({ t: 'ladder_attach', id: inter.id });
      else if (inter.kind === 'ladder_exit') net.send({ t: 'ladder_exit', stopY: state.pos.y, ground: state.pos.y < 0.8 ? 1 : 0 });
      else if (inter.kind === 'plant' || inter.kind === 'defuse') {
        state.plantingHeld = true;
        net.send({ t: 'bomb_action', action: inter.kind });
      }
    }
  }
  if (e.code === 'KeyG' && (state.self.nades[0] || 0) > 0 && state.round.phase === 'live') {
    state.holdingNade = 'frag';
  }
  if (e.code === 'KeyH' && (state.self.nades[1] || 0) > 0 && state.round.phase === 'live') {
    state.holdingNade = 'smoke';
  }
  if (e.code === 'KeyQ' && state.self.hasBomb) {
    net.send({ t: 'bomb_action', action: 'drop' });
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') {
    state.tabOpen = false;
    $('scoreboard-modal').classList.add('hidden');
  }
  if (e.code === 'KeyE' && state.plantingHeld) {
    state.plantingHeld = false;
    net.send({ t: 'bomb_action', action: 'stop' });
  }
  if (e.code === 'KeyG' && state.holdingNade === 'frag') {
    state.holdingNade = null;
    net.send({
      t: 'throw', kind: 'frag',
      x: state.pos.x, y: state.pos.y, z: state.pos.z,
      yaw: state.yaw, pitch: state.pitch, c: state.crouch ? 1 : 0,
    });
  }
  if (e.code === 'KeyH' && state.holdingNade === 'smoke') {
    state.holdingNade = null;
    net.send({
      t: 'throw', kind: 'smoke',
      x: state.pos.x, y: state.pos.y, z: state.pos.z,
      yaw: state.yaw, pitch: state.pitch, c: state.crouch ? 1 : 0,
    });
  }
});

function tryShoot() {
  if (!state.self.alive || state.round.phase !== 'live') return;
  if (state.self.reloading || state.holdingNade) return;
  const w = state.weapons[state.self.weapon];
  if (!w) return;
  const now = performance.now();
  if (now < state.nextClientShot) return;
  const am = (state.self.ammo && state.self.ammo[w.id]) || [0, 0];
  if (w.cat !== 'melee' && am[0] <= 0) return;

  state.nextClientShot = now + w.interval;
  state.matchStats.shotsFired++;
  sound.playShot(w.id, 0);
  viewModel.kick(w.id === 'sniper' ? 1.8 : w.id === 'knife' ? 1.5 : 1.0);
  net.send({
    t: 'shoot',
    x: state.pos.x, y: state.pos.y, z: state.pos.z,
    yaw: state.yaw, pitch: state.pitch,
    c: state.crouch ? 1 : 0, fl: state.flashlight ? 1 : 0,
  });
  if (!w.auto) state.firing = false;
}

// ---------------- MAIN LOOP ----------------
let lastTime = performance.now();
let fpsSmooth = 60;

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  fpsSmooth = fpsSmooth * 0.92 + (1 / dt) * 0.08;

  if (!screens.game.classList.contains('active')) return;

  const wDef = state.weapons[state.self.weapon];
  if (state.firing && wDef && wDef.auto && document.pointerLockElement === $('game-canvas')) {
    tryShoot();
  }

  // Movement physics
  let moveSpeed = 0;
  if (state.self.alive && state.round.phase !== 'freeze' && !state.buyOpen && !state.pauseOpen) {
    const wantCrouch = keys.has('ControlLeft') || keys.has('KeyC');
    if (wantCrouch) {
      state.crouch = true;
    } else if (state.crouch) {
      if (!world.insideWall(state.pos.x, state.pos.y, state.pos.z, false)) {
        state.crouch = false;
      }
    }

    if (state.ladderId) {
      const lad = (state.mapData.ladders || []).find((l) => l.id === state.ladderId);
      if (lad) {
        const climbDir = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
        state.pos.y = Math.max(lad.minY, Math.min(lad.maxY, state.pos.y + climbDir * (lad.climbSpeed || 3.4) * dt));
        moveSpeed = Math.abs(climbDir) * 3.4;
      }
    } else {
      let fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
      let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
      const sy = Math.sin(state.yaw);
      const cy = Math.cos(state.yaw);
      const mx = -sy * fwd + cy * strafe;
      const mz = -cy * fwd - sy * strafe;
      const walk = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const targetSpd = state.crouch ? 2.6 : walk ? 3.2 : 5.6;

      const prevX = state.pos.x;
      const prevZ = state.pos.z;
      state.grounded = world.movePlayer(
        state.pos, state.vel, dt, mx, mz, targetSpd, keys.has('Space'), state.crouch
      );
      moveSpeed = Math.hypot(state.pos.x - prevX, state.pos.z - prevZ) / dt;
      state.vel.x = (state.pos.x - prevX) / dt;
      state.vel.z = (state.pos.z - prevZ) / dt;

      if (state.grounded && moveSpeed > 3.5 && !state.crouch) {
        state.stepAccum += dt;
        if (state.stepAccum >= 0.38) {
          state.stepAccum = 0;
          sound.playStep();
        }
      }
    }
  }

  // Camera & Scope FOV
  const eyeH = state.crouch ? 1.15 : 1.6;
  world.camera.position.set(state.pos.x, state.pos.y + eyeH, state.pos.z);
  world.camera.rotation.y = state.yaw;
  world.camera.rotation.x = state.pitch;

  const isSniper = !!(wDef && wDef.scope);
  const targetFov = state.scoped && wDef ? (wDef.scope ? 22 : (wDef.ads || 64)) : 75;
  if (Math.abs(world.camera.fov - targetFov) > 0.1) {
    world.camera.fov += (targetFov - world.camera.fov) * Math.min(1, dt * 16);
    world.camera.updateProjectionMatrix();
  }
  $('scope-overlay').classList.toggle('hidden', !(state.scoped && isSniper));
  $('crosshair').classList.toggle('hidden', state.scoped);

  viewModel.update(dt, moveSpeed, state.self.reloading, state.scoped, isSniper);
  world.updateNadePreview(!!state.holdingNade, state.pos, state.yaw, state.pitch, state.vel, state.crouch, state.holdingNade);
  world.syncEntities(state.myId, state.players, state.grenades, state.bomb, dt);
  world.render();

  // Send pose at ~30 Hz
  if (state.self.alive && now - state.lastMoveSent >= 33) {
    state.lastMoveSent = now;
    net.send({
      t: 'move',
      x: Math.round(state.pos.x * 1000) / 1000,
      y: Math.round(state.pos.y * 1000) / 1000,
      z: Math.round(state.pos.z * 1000) / 1000,
      yaw: Math.round(state.yaw * 10000) / 10000,
      pitch: Math.round(state.pitch * 10000) / 10000,
      c: state.crouch ? 1 : 0,
      fl: state.flashlight ? 1 : 0,
    });
  }

  // Interact prompt
  const inter = nearestInteractable();
  const promptEl = $('interact-prompt');
  promptEl.classList.toggle('hidden', !inter);
  if (inter) promptEl.textContent = inter.label;

  // Radar & HUD timer
  const me = state.players.get(state.myId) || { id: state.myId, team: 'A' };
  drawRadar(
    $('radar-canvas'), state.mapData,
    { id: state.myId, team: me.team, x: state.pos.x, z: state.pos.z, yaw: state.yaw, alive: state.self.alive },
    state.players, state.bomb, state.spotted, now
  );
  updateHud();

  if (state.showPerf) {
    $('perf-overlay').textContent = `FPS: ${Math.round(fpsSmooth)} | Ping: ${Math.round(state.self.rtt || 0)} ms | Pos: ${state.pos.x.toFixed(1)}, ${state.pos.y.toFixed(1)}, ${state.pos.z.toFixed(1)}`;
  }
}

// Bootstrap
net.connect().catch(() => {});
refreshProfile();
refreshRoomsList();
requestAnimationFrame(tick);
