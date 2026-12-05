#!/usr/bin/env node
/**
 * AHIHI CS — Automated Map Quality Evaluator & Live 2.5D Bot Tester
 * Chấm điểm bản đồ theo 6 tiêu chí (thang 100) + mô phỏng Bot A vs Bot B thực tế trên NavGrid 2.5D.
 * Usage: node tools/evaluate_maps.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GameMap } = require('../server/src/game/map');
const { navFor } = require('../server/src/game/bots');
const { deriveBombSites } = require('../server/src/game/objective/BombSite');
const { Room } = require('../server/src/rooms/room');
const { Player } = require('../server/src/rooms/player');
const { BotAI, updateBots, FAKE_WS } = require('../server/src/game/bots');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_MAPS = path.join(ROOT, 'client', 'assets', 'maps');
const SERVER_MAPS = path.join(ROOT, 'server', 'src', 'maps');
const PACKS_DIR = path.join(CLIENT_MAPS, 'packs');

const FLAGSHIP_IDS = ['factory', 'nhatrang', 'hoian', 'iceland'];

function hasSpawnToSpawnLOS(gameMap, data) {
  const ptsA = data.spawns?.A?.points || [];
  const ptsB = data.spawns?.B?.points || [];
  let exposed = 0;
  for (const a of ptsA) {
    for (const b of ptsB) {
      const ox = a[0], oy = 1.6, oz = a[1];
      const dx = b[0] - ox, dy = 0, dz = b[1] - oz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-4) continue;
      const hit = gameMap.rayBoxes([ox, oy, oz], [dx / dist, 0, dz / dist], dist);
      if (!Number.isFinite(hit) || hit > dist - 0.5) exposed++;
    }
  }
  return exposed;
}

function pathLen(pts) {
  if (!pts || pts.length < 2) return Infinity;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, (pts[i].y || 0) - (pts[i - 1].y || 0), pts[i].z - pts[i - 1].z);
  }
  return total;
}

function evaluateMap(id, verifyLiveBots = false) {
  const clientPath = path.join(CLIENT_MAPS, `${id}.json`);
  const serverPath = path.join(SERVER_MAPS, `${id}.json`);
  const clientRaw = fs.readFileSync(clientPath, 'utf8');
  const serverRaw = fs.readFileSync(serverPath, 'utf8');
  const synced = clientRaw === serverRaw;
  const data = JSON.parse(clientRaw);
  const gm = new GameMap(data);
  const nav = navFor(gm);
  const sites = deriveBombSites(data, gm);

  const spA = data.spawns.A.points[2] || data.spawns.A.points[0];
  const spB = data.spawns.B.points[2] || data.spawns.B.points[0];
  const siteA = sites[0];
  const siteB = sites[1];

  // Đường đi NavGrid 2.5D
  const pAB = nav.path(spA[0], spA[1], spB[0], spB[1], 0, 0);
  const pA_siteA = nav.path(spA[0], spA[1], siteA.x, siteA.z, 0, siteA.y || 0);
  const pA_siteB = nav.path(spA[0], spA[1], siteB.x, siteB.z, 0, siteB.y || 0);
  const pB_siteA = nav.path(spB[0], spB[1], siteA.x, siteA.z, 0, siteA.y || 0);
  const pB_siteB = nav.path(spB[0], spB[1], siteB.x, siteB.z, 0, siteB.y || 0);

  // Kiểm tra leo tầng cao (>= 2.0m) trên NavGrid bằng một lần BFS từ spA (nhanh O(N))
  const elevatedZones = data.blueprint?.elevationZones || [];
  let elevationReachable = false;
  let elevatedTarget = null;
  {
    const startNode = nav.nearestNode(spA[0], spA[1], 0, true);
    if (startNode !== -1) {
      const seen = new Uint8Array(nav.numNodes);
      const q = new Int32Array(nav.numNodes);
      let qh = 0, qt = 0;
      seen[startNode] = 1;
      q[qt++] = startNode;
      const n = nav.n;
      while (qh < qt) {
        const cur = q[qh++];
        const cy = nav.nodeY[cur];
        if (cy >= 2.0) {
          const cell = nav.nodeCell[cur];
          const c = cell % n;
          const r = (cell - c) / n;
          elevationReachable = true;
          elevatedTarget = { x: nav.wx(c), y: cy, z: nav.wx(r) };
          break;
        }
        const cell = nav.nodeCell[cur];
        const cc = cell % n;
        const cr = (cell - cc) / n;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            const nc = cc + dc, nr = cr + dr;
            if (nc < 0 || nr < 0 || nc >= n || nr >= n) continue;
            const nCell = nr * n + nc;
            const h = nav.head[nCell];
            if (h < 0) continue;
            const cnt = nav.count[nCell];
            for (let k = 0; k < cnt; k++) {
              const ni = h + k;
              if (seen[ni]) continue;
              if (Math.abs(nav.nodeY[ni] - cy) <= 0.48) {
                seen[ni] = 1;
                q[qt++] = ni;
              }
            }
          }
        }
      }
    }
  }

  // 1. Tactical Layout Difference (25 pts)
  let layoutScore = 6;
  const bp = data.blueprint || null;
  if (bp) layoutScore += 6;
  if (data.footprint?.polygon && data.footprint.polygon.length >= 6 && (data.footprint.areaRatio || 1) < 0.9) layoutScore += 6;
  const asymSpawns = Math.abs(spA[0] + spB[0]) > 6 || Math.abs(Math.abs(spA[1]) - Math.abs(spB[1])) > 4 || Math.abs(spA[0] - spB[0]) > 10;
  if (asymSpawns) layoutScore += 4;
  if (Array.isArray(data.bombSites) && data.bombSites.length === 2) layoutScore += 3;
  layoutScore = Math.min(25, layoutScore);

  // 2. Architecture & Terrain (20 pts)
  let archScore = 4;
  const maxBoxY = Math.max(...data.boxes.map((b) => b.p[1] + b.s[1] / 2));
  const stairBoxes = data.boxes.filter((b) => b.p[1] * 2 <= 0.48 && b.s[1] <= 0.48);
  const walkableElevated = data.boxes.some((b) => b.p[1] + b.s[1] / 2 >= 2.0 && b.s[0] >= 2.5 && b.s[2] >= 2.5);
  if (walkableElevated && elevationReachable) archScore += 6;
  if (stairBoxes.length >= 4) archScore += 4;
  if (maxBoxY >= 4.5) archScore += 3;
  if (elevatedZones.length >= 1 && (bp?.landmarks?.length || 0) >= 3) archScore += 3;
  archScore = Math.min(20, archScore);

  // 3. Visual Identity & Props (20 pts)
  let visualScore = 4;
  const mats = new Set(data.boxes.map((b) => b.m));
  const decKinds = new Set((data.decor || []).map((d) => d.k));
  if (mats.size >= 4) visualScore += 4;
  else if (mats.size >= 3) visualScore += 2;
  if ((data.decor || []).length >= 14 && decKinds.size >= 3) visualScore += 5;
  else if ((data.decor || []).length >= 6) visualScore += 2;
  if (data.theme?.sky && data.theme?.fog && data.theme?.ambient?.length) visualScore += 4;
  const packExists = fs.existsSync(path.join(PACKS_DIR, id, 'scene.glb')) && fs.existsSync(path.join(PACKS_DIR, id, 'blueprint.json'));
  if (packExists) visualScore += 3;
  visualScore = Math.min(20, visualScore);

  // 4. Route Diversity >= 3 Lanes (15 pts)
  let routeScore = pAB ? 5 : 0;
  const declaredRoutes = bp?.routes || [];
  if (declaredRoutes.length >= 3) {
    // Verify each route has navigable waypoints
    let validRoutes = 0;
    for (const rt of declaredRoutes) {
      const wps = rt.waypoints || [];
      if (wps.length >= 2) {
        const w0 = wps[0];
        const w1 = wps[wps.length - 1];
        const p = nav.path(w0[0], w0[2], w1[0], w1[2], w0[1] || 0, w1[1] || 0);
        if (p && p.length >= 2) validRoutes++;
      }
    }
    if (validRoutes >= 4) routeScore += 10;
    else if (validRoutes >= 3) routeScore += 8;
    else if (validRoutes >= 2) routeScore += 4;
  } else if (pA_siteA && pA_siteB) {
    routeScore += 4;
  }
  routeScore = Math.min(15, routeScore);

  // 5. Two-Team Balance (10 pts)
  const exposedLOS = hasSpawnToSpawnLOS(gm, data);
  const dA_to_A = pathLen(pA_siteA);
  const dB_to_A = pathLen(pB_siteA);
  const dA_to_B = pathLen(pA_siteB);
  const dB_to_B = pathLen(pB_siteB);
  // Expect defenders (B) slightly closer or similar distance to sites, attack/defend parity reasonable
  const avgA = (dA_to_A + dA_to_B) / 2;
  const avgB = (dB_to_A + dB_to_B) / 2;
  const parityRatio = Number.isFinite(avgA) && Number.isFinite(avgB) && Math.max(avgA, avgB) > 0
    ? Math.min(avgA, avgB) / Math.max(avgA, avgB)
    : 0;
  let balanceScore = 0;
  if (exposedLOS === 0) balanceScore += 5;
  if (parityRatio >= 0.72) balanceScore += 5;
  else if (parityRatio >= 0.55) balanceScore += 3;
  balanceScore = Math.min(10, balanceScore);

  // 6. Performance Budget (10 pts)
  const boxCount = data.boxes.length;
  const decorCount = (data.decor || []).length;
  let perfScore = 0;
  if (boxCount <= 160) perfScore += 5;
  else if (boxCount <= 260) perfScore += 3;
  if (decorCount <= 150) perfScore += 5;
  else if (decorCount <= 250) perfScore += 3;

  const totalScore = layoutScore + archScore + visualScore + routeScore + balanceScore + perfScore;

  // Live Bot A vs Bot B Verification
  let botSim = { tested: false, passed: true, botAMovedM: 0, botBMovedM: 0, botASiteOk: true, botBSiteOk: true };
  if (verifyLiveBots) {
    const room = new Room('EVAL', null);
    room.settings.map = id;
    room.map = gm;
    room.match.phase = 'live';
    room.match.round = 1;

    const botA = new Player(9001, 'EvalBotA', FAKE_WS());
    botA.isBot = true; botA.team = 'A'; botA.alive = true; botA.level = 4;
    botA.x = spA[0]; botA.y = 0; botA.z = spA[1];
    botA.ai = new BotAI(botA, 4);
    botA.ai.goal = { x: siteA.x, y: siteA.y || 0, z: siteA.z };

    const botB = new Player(9002, 'EvalBotB', FAKE_WS());
    botB.isBot = true; botB.team = 'B'; botB.alive = true; botB.level = 4;
    botB.x = spB[0]; botB.y = 0; botB.z = spB[1];
    botB.ai = new BotAI(botB, 4);
    botB.ai.goal = { x: siteB.x, y: siteB.y || 0, z: siteB.z };

    room.players.set(botA.id, botA);
    room.players.set(botB.id, botB);

    let now = 10000;
    for (let step = 0; step < 260; step++) {
      now += 50;
      updateBots(room, now);
    }

    const movedA = Math.hypot(botA.x - spA[0], botA.z - spA[1]);
    const movedB = Math.hypot(botB.x - spB[0], botB.z - spB[1]);
    const distSiteA = Math.hypot(botA.x - siteA.x, botA.z - siteA.z);
    const distSiteB = Math.hypot(botB.x - siteB.x, botB.z - siteB.z);
    const reachedA = distSiteA < 8.0 || movedA > 14.0;
    const reachedB = distSiteB < 8.0 || movedB > 14.0;
    botSim = {
      tested: true,
      passed: synced && !!pAB && !!pA_siteA && !!pB_siteB && elevationReachable && exposedLOS === 0 && reachedA && reachedB,
      botAMovedM: Number(movedA.toFixed(1)),
      botBMovedM: Number(movedB.toFixed(1)),
      distSiteA: Number(distSiteA.toFixed(1)),
      distSiteB: Number(distSiteB.toFixed(1)),
      elevatedTarget,
    };
  }

  return {
    id,
    name: data.name,
    synced,
    boxes: boxCount,
    decor: decorCount,
    exposedLOS,
    parityRatio: Number(parityRatio.toFixed(2)),
    elevationReachable,
    scores: {
      layout: layoutScore,
      architecture: archScore,
      visuals: visualScore,
      routes: routeScore,
      balance: balanceScore,
      performance: perfScore,
      total: totalScore,
    },
    botSim,
  };
}

function main() {
  const allIds = fs.readdirSync(CLIENT_MAPS).filter((f) => f.endsWith('.json') && f !== 'catalog.json').map((f) => f.slice(0, -5)).sort();
  console.log('=== AHIHI MAP QUALITY EVALUATOR (0.12) ===');
  console.log(`Tổng số bản đồ JSON: ${allIds.length} | Flagship tiêu biểu: ${FLAGSHIP_IDS.join(', ')}\n`);

  const flagshipReports = [];
  let flagshipFail = 0;

  for (const id of FLAGSHIP_IDS) {
    const rep = evaluateMap(id, true);
    flagshipReports.push(rep);
    const s = rep.scores;
    const ok = s.total >= 85 && rep.botSim.passed;
    if (!ok) flagshipFail++;
    console.log(
      `${ok ? '✓' : '✗'} [${id.padEnd(8)}] ${rep.name.padEnd(24)} | Tổng: ${s.total}/100 ` +
      `(L:${s.layout}/25 A:${s.architecture}/20 V:${s.visuals}/20 R:${s.routes}/15 B:${s.balance}/10 P:${s.performance}/10) ` +
      `| LOS:${rep.exposedLOS} | Parity:${rep.parityRatio} | BotA:${rep.botSim.botAMovedM}m BotB:${rep.botSim.botBMovedM}m`
    );
  }

  console.log('\n--- Tổng quan toàn bộ kho bản đồ ---');
  let lowCount = 0;
  for (const id of allIds) {
    if (FLAGSHIP_IDS.includes(id)) continue;
    const rep = evaluateMap(id, false);
    if (rep.scores.total < 70) lowCount++;
    console.log(`  · ${id.padEnd(12)} ${String(rep.scores.total).padStart(3)}/100  (boxes=${String(rep.boxes).padStart(3)}, decor=${String(rep.decor).padStart(3)}, LOS=${rep.exposedLOS})`);
  }
  console.log(`\nBản đồ tiêu chuẩn < 70 điểm (cần nâng cấp tiếp theo ở giai đoạn sau): ${lowCount}`);

  if (flagshipFail > 0) {
    console.error(`\nCÓ ${flagshipFail} BẢN ĐỒ FLAGSHIP CHƯA ĐẠT >= 85/100 HOẶC LỖI BOT!`);
    process.exit(1);
  }
  console.log('\nTẤT CẢ 4 BẢN ĐỒ FLAGSHIP ĐẠT >= 85/100 & QUA KIỂM THỬ BOT 2.5D.');
}

main();
