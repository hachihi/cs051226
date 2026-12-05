// Author the HCH layout in server/src/maps. Publish it to the client before numbering the catalog.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_MAPS = path.join(ROOT, 'client/assets/maps');
const SERVER_MAPS = path.join(ROOT, 'server/src/maps');
const pho = JSON.parse(fs.readFileSync(path.join(SERVER_MAPS, 'pho_cong_nghe.json'), 'utf8'));
fs.writeFileSync(path.join(CLIENT_MAPS, 'pho_cong_nghe.json'), JSON.stringify(pho));
// 2. Đánh số thứ tự 1..N cho tất cả bản đồ theo thứ tự cố định: pho_cong_nghe đầu tiên, các map còn lại theo bảng chữ cái id
const allIds = fs.readdirSync(CLIENT_MAPS)
  .filter((f) => f.endsWith('.json') && f !== 'catalog.json')
  .map((f) => f.slice(0, -5))
  .sort((a, b) => (a === 'pho_cong_nghe' ? -1 : b === 'pho_cong_nghe' ? 1 : a.localeCompare(b)));

allIds.forEach((id, idx) => {
  const num = idx + 1;
  const cPath = path.join(CLIENT_MAPS, id + '.json');
  const sPath = path.join(SERVER_MAPS, id + '.json');
  const data = JSON.parse(fs.readFileSync(cPath, 'utf8'));
  const cleanName = String(data.name || id).replace(/^\d+\.\s*/, '');
  data.name = `${num}. ${cleanName}`;
  const out = JSON.stringify(data);
  fs.writeFileSync(cPath, out, 'utf8');
  fs.writeFileSync(sPath, out, 'utf8');
});

console.log(`Generated pho_cong_nghe (${pho.boxes.length} boxes, ${pho.decor.length} decor, ${pho.signs.length} signs) & numbered ${allIds.length} maps.`);
