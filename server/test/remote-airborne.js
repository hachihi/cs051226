'use strict';
const assert = require('assert');
const { applyPose } = require('../src/game/movement');
function player(y = 0) {
  return { x:0, y, z:0, yaw:0, pitch:0, alive:true, crouch:false,
    lastMoveAt:1000, lastCorrect:0, budget:3.5, vUp:3.5, vDown:3.5,
    riseSince:0, speed:0, vx:0, vy:0, vz:0,
    send() {} };
}
const room = { match:{phase:'live'}, map:{ maxY:20, bounds:100,
  insideWall(){ return false; },
  supported(x,y,z){ return Math.abs(y-0)<0.06 || Math.abs(y-0.42)<0.06 || Math.abs(y-0.84)<0.06; }
}};
const p = player(0);
assert.strictEqual(applyPose(room,p,{x:0,y:0.42,z:0,yaw:0,pitch:0,c:0},1016),true);
assert.strictEqual(p.airborne,false,'đi lên bậc thang có mặt đỡ không được đánh dấu đang bay');
assert.ok(p.airUntil>1016,'airUntil vẫn được giữ riêng cho logic tản đạn cũ');
assert.strictEqual(applyPose(room,p,{x:0,y:0.72,z:0,yaw:0,pitch:0,c:0},1032),true);
assert.strictEqual(p.airborne,true,'vị trí không có mặt đỡ phải được đánh dấu đang trên không');
console.log('REMOTE AIRBORNE OK');
