'use strict';
const assert = require('assert');
const { RoomManager } = require('../src/rooms/roomManager');
const { Player } = require('../src/rooms/player');
const { applyDamage } = require('../src/combat/combat');
const { WEAPONS } = require('../src/combat/weapons');
const { ProfileStore } = require('../src/services/profileStore');
const { audit } = require('../src/security/audit');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ok = (s) => console.log('  ✓', s);
const mkHuman = (id, name) => new Player(id, name, { readyState: 1, sent: [], send(s) { this.sent.push(JSON.parse(s)); } });

// 1. Private room password, ready, balance, voteMap, kick
{
  const mgr = new RoomManager();
  const r = mgr.createRoom();
  r.setPassword('secret123');
  assert.strictEqual(r.settings.hasPassword, true);
  assert.strictEqual(r.verifyPassword('wrong'), false);
  assert.strictEqual(r.verifyPassword('secret123'), true);

  const h = mkHuman(1, 'Host');
  const p2 = mkHuman(2, 'Guest2');
  const p3 = mkHuman(3, 'Guest3');
  r.addPlayer(h); r.addPlayer(p2); r.addPlayer(p3);
  r.toggleReady(p2);
  assert.strictEqual(p2.ready, true);

  r.switchTeam(h, 'A');
  r.switchTeam(p2, 'A');
  r.switchTeam(p3, 'A');
  assert.strictEqual(r.balanceTeams(h), null);
  assert.ok(Math.abs(r.teamCount('A') - r.teamCount('B')) <= 1, 'team balanced');

  assert.strictEqual(r.voteMap(h, 'saigon'), null);
  assert.strictEqual(r.voteMap(p2, 'saigon'), null);
  assert.strictEqual(r.settings.map, 'saigon');
  ok('Phòng riêng, sẵn sàng, cân bằng đội và bỏ phiếu bản đồ hoạt động');
}

// 2. TDM & GunGame modes + Assists
{
  const mgr = new RoomManager();
  const r = mgr.createRoom();
  const a1 = mkHuman(10, 'Alpha1');
  const a2 = mkHuman(11, 'Alpha2');
  const b1 = mkHuman(12, 'Bravo1');
  r.addPlayer(a1); r.addPlayer(a2); r.addPlayer(b1);
  r.moveMember(a1, a2.id, 'A');
  r.moveMember(a1, b1.id, 'B');
  r.setSettings(a1, { mode: 'tdm', tdmTarget: 10 });
  const now = Date.now();
  r.match.start(now);
  r.match.phase = 'live';
  a1.spawnProtectUntil = 0; a2.spawnProtectUntil = 0; b1.spawnProtectUntil = 0;

  // a1 gây 40 dmg, rồi a2 hạ gục b1 -> a1 được tính assist!
  applyDamage(r, a1, b1, 40, false, WEAPONS.rifle, now);
  applyDamage(r, a2, b1, 120, true, WEAPONS.ak, now + 50);
  assert.strictEqual(a2.kills, 1);
  assert.strictEqual(a1.assists, 1);
  assert.strictEqual(r.match.score.A, 1);
  assert.ok(b1.respawnAt > now, 'TDM hẹn hồi sinh cho nạn nhân');

  // GunGame mode
  const r2 = mgr.createRoom();
  const g1 = mkHuman(20, 'GG1');
  const g2 = mkHuman(21, 'GG2');
  r2.addPlayer(g1); r2.addPlayer(g2);
  r2.setSettings(g1, { mode: 'gungame' });
  r2.match.start(now);
  r2.match.phase = 'live';
  g1.spawnProtectUntil = 0; g2.spawnProtectUntil = 0;
  assert.strictEqual(g1.weapon, 'pistol');
  applyDamage(r2, g1, g2, 220, true, WEAPONS.pistol, now);
  assert.strictEqual(g1.ggTier, 1);
  assert.strictEqual(g1.weapon, 'deagle');
  ok('Chế độ TDM (hồi sinh + hỗ trợ) và GunGame (lên cấp súng) hoạt động');
}

// 3. ProfileStore & SecurityAudit
{
  const tmpFile = path.join(os.tmpdir(), `hachihi_profiles_${Date.now()}.json`);
  const store = new ProfileStore(tmpFile);
  store.updateProfile('tester1', { name: 'TesterOne', loadout: { operatorVariant: 2, weaponFinish: 'cobalt' } });
  const res = store.recordMatch('tester1', { won: true, kills: 16, deaths: 4, assists: 3, headshots: 10, mode: 'tdm', map: 'warehouse' });
  assert.ok(res.gainedXp > 0);
  assert.ok(res.profile.level >= 2);
  assert.ok(res.profile.achievements.includes('first_blood'));
  assert.ok(res.profile.achievements.includes('tdm_ace'));
  assert.ok(res.profile.achievements.includes('sharpshooter_10hs'));
  assert.strictEqual(res.profile.loadout.weaponFinish, 'cobalt');
  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);

  audit.record('rapid_fire', { pid: 99 });
  const snap = audit.snapshot();
  assert.ok(snap.totals.rapid_fire >= 1);
  ok('ProfileStore (XP, thành tích, lịch sử trận) và SecurityAudit hoạt động');
}

console.log('\nPHASE2 OK');
