'use strict';
// Kiểm thử đèn phòng đa bản đồ, kiểm tra độ cao công tắc theo tầng và trạng thái đèn pin trong snapshot.
const assert = require('assert');
const { Room } = require('../src/rooms/room');
const { Player } = require('../src/rooms/player');
const { GameMap, getMap } = require('../src/game/map');
const { applyPose } = require('../src/game/movement');

// 1. Tắt/bật đèn phòng ở các bản đồ không phải mansion (warehouse, dalat, seoul)
for (const mapId of ['warehouse', 'dalat', 'seoul']) {
  const room = new Room('LGHT', {});
  room.map = new GameMap(getMap(mapId).data);
  room.settings.map = mapId;
  const cfg = room.map.data.roomLights[0];
  const messages = [];
  const p = new Player(1, 'Tester', { readyState: 1, send: (s) => messages.push(JSON.parse(s)) });
  p.alive = true;
  room.addPlayer(p);

  p.x = cfg.switch[0] + Math.sin(cfg.yaw || 0) * 0.8;
  p.y = 0;
  p.z = cfg.switch[2] + Math.cos(cfg.yaw || 0) * 0.8;

  const toggled = room.toggleMapLight(p, cfg.id);
  assert.strictEqual(toggled, true, `${mapId}: đứng gần công tắc phải bật/tắt được đèn`);
  assert.strictEqual(room.mapLightStates[cfg.id], false, `${mapId}: trạng thái đèn phải chuyển sang tắt`);
  assert.strictEqual(room.info().mapLights[cfg.id], false, `${mapId}: room.info().mapLights phải đồng bộ`);
}

// 2. Mansion: kiểm tra độ cao theo tầng (người ở tầng 1 không bật được công tắc tầng 2) + đèn pin snapshot e[10]
{
  const room = new Room('MANS', {});
  room.map = new GameMap(getMap('mansion').data);
  room.settings.map = 'mansion';
  const upper = room.map.data.roomLights.find((r) => r.yRange && r.yRange[0] > 5);
  assert(upper, 'mansion phải có đèn tầng 2');

  const packets = [];
  const p1 = new Player(1, 'F1', { readyState: 1, send: (s) => packets.push(JSON.parse(s)) });
  const p2 = new Player(2, 'F2', { readyState: 1, send() {} });
  p1.alive = true; p2.alive = true;
  room.addPlayer(p1); room.addPlayer(p2);

  // Đứng ở tầng 1 ngay bên dưới công tắc tầng 2
  p1.x = upper.switch[0]; p1.y = 0; p1.z = upper.switch[2];
  assert.strictEqual(room.toggleMapLight(p1, upper.id), false, 'đứng tầng 1 không được bật/tắt công tắc tầng 2');

  // Lên tầng 2 đứng cạnh công tắc
  p1.y = 8.45;
  assert.strictEqual(room.toggleMapLight(p1, upper.id), true, 'lên tầng 2 đứng cạnh công tắc phải tương tác được');

  // Đèn pin qua pose -> snapshot e[10]
  room.match.phase = 'live';
  applyPose(room, p1, { x: p1.x, y: p1.y, z: p1.z, yaw: 0, pitch: 0.1, fl: 1 }, Date.now());
  assert.strictEqual(p1.flashlight, true);
  packets.length = 0;
  room.broadcastSnapshot(Date.now());
  const snap = packets.find((m) => m.t === 'snap');
  const me = snap.p.find((e) => e[0] === 1);
  assert.strictEqual(me[10], 1, 'snapshot e[10] phải phản ánh đèn pin đang bật');

  p1.spawn('A', 0, room.map);
  assert.strictEqual(p1.flashlight, false, 'hồi sinh đặt lại đèn pin về tắt');
}

console.log('ROOM LIGHTS OK');
