'use strict';
// Kiểm thử bản đồ: mọi bản đồ nạp được, spawn không kẹt trong tường, tia bắn/va chạm hoạt động, người chơi vào phòng chọn được bản đồ.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { getMap, listMaps, listMapIds } = require('../src/game/map');
const { Room } = require('../src/rooms/room');
const { Player } = require('../src/rooms/player');
const C = require('../src/config');

const ok = (s) => console.log('  ✓', s);
const mk = (id, name) => new Player(id, name, { readyState: 1, send() {} });

{
  const ids = listMapIds();
  assert.ok(ids.length >= 7, 'cần ít nhất 7 bản đồ, có ' + ids.length);
  for (const id of ids) {
    const m = getMap(id);
    assert.strictEqual(m.id, id);
    for (const team of ['A', 'B']) {
      for (let i = 0; i < 5; i++) {
        const s = m.spawn(team, i);
        assert.ok(!m.insideWall(s.x, s.y, s.z), `${id}: spawn ${team}${i} kẹt trong tường`);
        assert.ok(Math.abs(s.x) < m.bounds && Math.abs(s.z) < m.bounds, `${id}: spawn ngoài biên`);
      }
    }
    // Tia từ tâm ra ngoài phải bị tường bao chặn trước khi ra khỏi bản đồ
    const t = m.rayBoxes([0, 1.6, 0], [1, 0, 0], 500);
    assert.ok(t < m.size / 2 + 2, `${id}: không có tường bao`);
    // Không có đường ngắm thẳng tầm mắt (y=1.6) giữa điểm spawn đội A và đội B
    let exposed = 0;
    for (const a of m.data.spawns.A.points) {
      for (const b of m.data.spawns.B.points) {
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const dist = Math.hypot(dx, dz);
        if (dist < 1e-4) continue;
        const hit = m.rayBoxes([a[0], 1.6, a[1]], [dx / dist, 0, dz / dist], dist);
        if (!Number.isFinite(hit) || hit > dist - 0.5) exposed++;
      }
    }
    assert.strictEqual(exposed, 0, `${id}: còn ${exposed} tia nhìn thẳng từ spawn A sang spawn B`);
  }
  ok(`${ids.length} bản đồ nạp được, spawn hợp lệ, có tường bao và không nhìn thẳng giữa 2 đội: ${ids.join(', ')}`);
}

{
  const list = listMaps();
  const sizes = list.map((m) => m.size);
  assert.ok(Math.min(...sizes) <= 44 && Math.max(...sizes) >= 90, 'cần có bản đồ nhỏ (≤44) và rất lớn (≥90)');
  for (const m of list) assert.ok(m.name && m.desc, m.id + ' thiếu tên/mô tả');
  ok(`Kích thước từ ${Math.min(...sizes)}m đến ${Math.max(...sizes)}m, mỗi bản đồ có tên và mô tả`);
}

{
  // Client và server dùng cùng dữ liệu bản đồ
  const cdir = path.join(__dirname, '..', '..', 'client', 'assets', 'maps');
  if (fs.existsSync(cdir)) {
    for (const id of listMapIds()) {
      const a = fs.readFileSync(path.join(__dirname, '..', 'src', 'maps', id + '.json'), 'utf8');
      const b = fs.readFileSync(path.join(cdir, id + '.json'), 'utf8');
      assert.strictEqual(a, b, `${id}: client/assets/maps khác server/src/maps`);
    }
    ok('Dữ liệu bản đồ client và server giống hệt nhau');
  }
}

{
  const r = new Room('7777', {});
  const a = mk(1, 'a'); const b = mk(2, 'b');
  r.addPlayer(a); r.addPlayer(b);
  assert.strictEqual(C.ROUND_MS, 180000);
  assert.strictEqual(r.settings.roundSec, 180);
  assert.strictEqual(r.setSettings(b, { roundSec: 120 }), 'Chỉ chủ phòng mới đổi được tuỳ chọn.');
  assert.strictEqual(r.setSettings(a, { roundSec: 240 }), null);
  assert.strictEqual(r.settings.roundSec, 240);
  r.setSettings(a, { roundSec: 15 }); // ngoài khoảng 60..600 bị bỏ qua
  assert.strictEqual(r.settings.roundSec, 240);
  r.setSettings(a, { roundSec: 120 });
  assert.strictEqual(r.settings.roundSec, 120);

  assert.strictEqual(r.map.id, 'pho_cong_nghe');
  assert.strictEqual(r.setSettings(b, { map: 'giza' }), 'Chỉ chủ phòng mới đổi được tuỳ chọn.');
  assert.strictEqual(r.setSettings(a, { map: 'giza' }), null);
  assert.strictEqual(r.map.id, 'giza');
  assert.strictEqual(r.settings.map, 'giza');
  r.setSettings(a, { map: '../../etc/passwd' });
  assert.strictEqual(r.map.id, 'pho_cong_nghe', 'id lạ rơi về bản đồ mặc định');
  r.setSettings(a, { map: 'bridge' });
  r.match.start(1000);
  const s = r.map.spawn('A', 0);
  assert.strictEqual(a.z === s.z || b.z === s.z, true, 'người chơi xuất hiện đúng điểm spawn của bản đồ đang chọn');
  assert.strictEqual(r.setSettings(a, { map: 'giza' }), 'Chỉ đổi được ở phòng chờ.');
  assert.strictEqual(r.setSettings(a, { roundSec: 300 }), 'Chỉ đổi được ở phòng chờ.');
  ok('Chủ phòng chọn bản đồ và thời gian vòng (mặc định 180s) ở phòng chờ; giá trị lạ/đang trận bị từ chối');
}

{
  // Độ cao hợp lệ phụ thuộc bản đồ (tường thành cao 5m, tháp cao hơn)
  assert.ok(getMap('greatwall').maxY > 6);
  assert.ok(getMap('warehouse').maxY >= 4);
  ok('Giới hạn độ cao theo từng bản đồ');
}
console.log('\nMAPS OK');
