export function drawRadar(canvas, mapData, selfState, playersMap, bombState, spottedIds, now) {
  if (!canvas || !mapData) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const half = (mapData.size || 80) * 0.5;
  const scale = w / (half * 2);
  const toScreen = (x, z) => [w * 0.5 + x * scale, h * 0.5 + z * scale];

  ctx.fillStyle = 'rgba(12, 19, 28, 0.85)';
  ctx.fillRect(0, 0, w, h);

  // Draw map boxes
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  for (const b of mapData.boxes || []) {
    if (b.hidden || b.p[1] - b.s[1] * 0.5 > 4.5) continue;
    const [sx, sy] = toScreen(b.p[0] - b.s[0] * 0.5, b.p[2] - b.s[2] * 0.5);
    ctx.fillRect(sx, sy, Math.max(1, b.s[0] * scale), Math.max(1, b.s[2] * scale));
  }

  // Draw bomb sites A / B
  for (const site of mapData.bombSites || []) {
    const [sx, sy] = toScreen(site.x, site.z);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(6, (site.radius || 3.8) * scale), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(site.id, sx - 3, sy + 3);
  }

  // Bomb position
  if (bombState && (bombState.st === 'dropped' || bombState.st === 'planted')) {
    const [bx, by] = toScreen(bombState.x, bombState.z);
    ctx.fillStyle = bombState.st === 'planted' ? '#ef4444' : '#facc15';
    ctx.fillRect(bx - 3, by - 3, 6, 6);
  }

  // Other players
  for (const p of playersMap.values()) {
    if (!p.alive || p.id === selfState.id) continue;
    const isAlly = p.team === selfState.team;
    const lastSpot = spottedIds.get(p.id) || 0;
    if (!isAlly && now - lastSpot > 2200) continue;

    const [px, py] = toScreen(p.x, p.z);
    ctx.fillStyle = isAlly ? '#38bdf8' : '#ef4444';
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Self player + FOV cone
  if (selfState.alive) {
    const [sx, sy] = toScreen(selfState.x, selfState.z);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(-selfState.yaw);
    ctx.fillStyle = 'rgba(74, 222, 128, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-9, -18);
    ctx.lineTo(9, -18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
