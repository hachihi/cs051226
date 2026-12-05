'use strict';
const assert = require('assert');
const { Room } = require('../src/rooms/room');
const { Player } = require('../src/rooms/player');
const { GameMap, getMap } = require('../src/game/map');

const room = new Room('DOOR', {});
room.map = new GameMap(getMap('mansion').data);
room.settings.map = 'mansion';
const door = room.map.data.doors[0];
const player = new Player(1, 'DoorTester', { readyState: 1, send() {} });
player.alive = true;
player.x = door.p[0]; player.y = door.p[1]; player.z = door.p[2];

assert(room.map.insideWall(player.x, player.y, player.z), 'cửa đóng phải chặn người chơi');
assert(room.toggleMapDoor(player, door.id), 'người đứng gần cửa được phép tương tác');
assert.strictEqual(room.mapDoorStates[door.id], true);
assert(!room.map.insideWall(player.x, player.y, player.z), 'cửa mở phải bỏ collider');
assert(room.toggleMapDoor(player, door.id), 'có thể đóng lại cửa');
assert(room.map.insideWall(player.x, player.y, player.z), 'cửa đóng lại phải có collider');

// Cửa gỗ chặn đường đạn, chịu sát thương và bị phá sẽ bỏ collider.
const ray = room.map.rayDoor([door.p[0] - 2, door.p[1] + 1, door.p[2]], [1, 0, 0], 10);
assert(ray && ray.id === door.id, 'tia đạn phải nhận diện cửa gỗ gần nhất');
assert(room.damageMapDoor(door.id, 75, player), 'cửa phải nhận sát thương');
assert(!room.mapBrokenDoors[door.id], 'cửa chưa vỡ khi còn HP');
assert(room.damageMapDoor(door.id, 75, player), 'cửa phải nhận phát bắn cuối');
assert(room.mapBrokenDoors[door.id], 'cửa phải chuyển sang trạng thái vỡ');
assert(!room.map.insideWall(player.x, player.y, player.z), 'cửa vỡ phải bỏ collider');
assert.strictEqual(room.toggleMapDoor(player, door.id), false, 'không thể tương tác cửa đã vỡ');
console.log('MANSION DOORS OK');
