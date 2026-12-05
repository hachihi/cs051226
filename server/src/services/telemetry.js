'use strict';

function getDiagnostics(manager, audit) {
  const mem = process.memoryUsage();
  let humanPlayers = 0;
  let botPlayers = 0;
  let rttSum = 0;
  let rttCount = 0;
  let jitterSum = 0;

  for (const r of manager.rooms.values()) {
    for (const p of r.players.values()) {
      if (p.isBot) {
        botPlayers++;
      } else {
        humanPlayers++;
        if (p.connected) {
          rttSum += p.rtt || 0;
          jitterSum += p.jitter || 0;
          rttCount++;
        }
      }
    }
  }

  return {
    ok: true,
    uptimeSec: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round(mem.rss / 1048576),
      heapUsed: Math.round(mem.heapUsed / 1048576),
    },
    rooms: manager.rooms.size,
    humans: humanPlayers,
    bots: botPlayers,
    avgPingMs: rttCount ? Math.round(rttSum / rttCount) : 0,
    avgJitterMs: rttCount ? Math.round(jitterSum / rttCount) : 0,
    security: audit ? audit.snapshot() : { totals: {}, recent: [] },
  };
}

module.exports = { getDiagnostics };
