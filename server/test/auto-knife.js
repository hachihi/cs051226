'use strict';
const assert = require('assert');
const { Room } = require('../src/rooms/room');
const { Player } = require('../src/rooms/player');
const { handleShoot } = require('../src/combat/combat');
const { GameMap, getMap } = require('../src/game/map');

const ws = { readyState: 1, sent: [], send(raw) { this.sent.push(JSON.parse(raw)); } };
const room = new Room('KNIFE', {});
room.settings.map = 'mansion';
room.map = new GameMap(getMap('mansion').data);
const p = new Player(1, 'KnifeTester', ws);
room.addPlayer(p);
room.match.phase = 'live';
p.alive = true;
p.team = 'A';
p.weapon = 'pistol';
p.owned = ['pistol', 'knife'];
p.ammo.pistol.mag = 1;
p.ammo.pistol.reserve = 0;
p.nextShot = 0;
p.x = -22; p.y = 8.45; p.z = 5.2; p.yaw = 0; p.pitch = 0;

handleShoot(room, p, 1000, () => 0.5);
assert.strictEqual(p.ammo.pistol.mag, 0, 'phát cuối phải tiêu thụ viên đạn cuối');
assert.strictEqual(p.weapon, 'knife', 'hết toàn bộ đạn phải tự chuyển sang dao');
assert.ok(ws.sent.some((m) => m.t === 'self' && m.weapon === 'knife'), 'server phải gửi trạng thái dao cho client');
assert.ok(room.mapDoorHealth['bedroom-left-front'] < 150, 'phát đạn phải gây sát thương lên cửa gỗ Mansion');
console.log('AUTO KNIFE OK');
