'use strict';

// The same authority runs in a multiplayer room and in the offline host.
function landing(data, player) {
  const lift = data?.lift;
  if (!lift || Math.abs(player.x - lift.x) > 0.41 || Math.abs(player.z - lift.z) > 0.5) return -1;
  return lift.levels.findIndex(y => Math.abs(y - player.y) < 0.22);
}

function notify(room, player, result) {
  const message = { t: 'lift_res', ...result };
  if (room.emitTo) room.emitTo(player, message);
  else player.send(message);
}

function request(room, player, now) {
  const match = room.match || room;
  const from = landing(room.map.data, player);
  if (!player.alive || player.ladderId || from < 0 || match.phase !== 'live') return;
  if (room.liftTrip) {
    notify(room, player, {msg:'Thang máy đang bận.'});
    return;
  }
  const lift = room.map.data.lift;
  room.liftTrip = { player, map: room.map, round: match.round, deaths: player.deaths, from, end: now + lift.travelMs };
  notify(room, player, {msg:'Thang máy đang chạy đến ' + lift.labels[1-from]});
}

function update(room, now) {
  const trip = room.liftTrip;
  if (!trip) return;
  const {player, map, from} = trip;
  const match = room.match || room;
  if (map !== room.map || match.phase !== 'live' || trip.round !== match.round ||
      room.players.get(player.id) !== player || player.connected === false ||
      !player.alive || player.deaths !== trip.deaths || landing(map.data, player) !== from) {
    room.liftTrip = null;
    return;
  }
  if (now < trip.end) return;
  room.liftTrip = null;
  const lift = map.data.lift;
  const target = 1-from;
  const y = lift.levels[target];
  for (const other of room.players.values()) {
    if (other !== player && other.alive && Math.abs(other.y-y)<1.7 &&
        Math.hypot(other.x-lift.x,other.z-lift.z)<0.85) {
      notify(room, player, {msg:'Cabin tầng đến đang có người.'});
      return;
    }
  }
  if (map.insideWall(lift.x, y, lift.z, false)) {
    notify(room, player, {msg:'Cabin tầng đến đang bị chắn.'});
    return;
  }
  Object.assign(player, {x:lift.x, y, z:lift.z, vx:0, vy:0, vz:0, airborne:false,
    crouch:false, riseSince:0, budget:0, lastMoveAt:now});
  notify(room, player, {arrived:true, x:player.x, y, z:player.z, msg:lift.labels[target]});
}

module.exports = { landing, request, update };
