'use strict';
const C = require('../config');
const { GUNGAME_LADDER, switchWeapon } = require('../combat/combat');
const { freshAmmo } = require('../combat/weapons');

// Luật trận: competitive | casual | tdm | gungame | custom
class Match {
  constructor(room) {
    this.room = room;
    this.reset();
  }

  reset() {
    this.phase = 'lobby'; // lobby | freeze | live | roundEnd | matchEnd
    this.round = 0;
    this.score = { A: 0, B: 0 };
    this.phaseEnd = 0;
    this.participants = { A: 0, B: 0 };
    this.twoSided = false;
    this.lastWinner = null;
    this.winReason = 'elim';
    this.matchWinner = null;
    this.winStreak = { A: 0, B: 0 };
    this.lossStreak = { A: 0, B: 0 };
    this.liveStartedAt = 0;
  }

  get running() {
    return this.phase !== 'lobby';
  }

  get mode() {
    return (this.room.settings && this.room.settings.mode) || 'competitive';
  }

  oneSided() {
    return this.room.teamCount('A') === 0 || this.room.teamCount('B') === 0;
  }

  aliveCount(team) {
    let n = 0;
    for (const p of this.room.players.values()) if (p.team === team && p.alive) n++;
    return n;
  }

  pickSafeSpawn(team, idx) {
    const room = this.room;
    const pts = (room.map.data.spawns[team] && room.map.data.spawns[team].points) || [];
    if (this.mode !== 'tdm' && this.mode !== 'gungame') return room.map.spawn(team, idx);
    let best = room.map.spawn(team, idx);
    let bestDist = -1;
    for (let i = 0; i < Math.max(1, pts.length); i++) {
      const cand = room.map.spawn(team, i);
      let minEnemy = 1e9;
      for (const e of room.players.values()) {
        if (!e.alive || e.team === team) continue;
        const d = Math.hypot(e.x - cand.x, e.z - cand.z);
        if (d < minEnemy) minEnemy = d;
      }
      if (minEnemy > bestDist) {
        bestDist = minEnemy;
        best = cand;
      }
    }
    return best;
  }

  start(now) {
    if (this.phase !== 'lobby') return false;
    const room = this.room;
    this.reset();
    this.twoSided = room.teamCount('A') > 0 && room.teamCount('B') > 0;
    const startCash = this.mode === 'casual' ? Math.max(C.START_MONEY, 1200) : (this.mode === 'tdm' ? 4000 : C.START_MONEY);
    for (const p of room.players.values()) {
      p.kills = 0; p.deaths = 0; p.assists = 0;
      p.money = startCash;
      p.ggTier = 0;
      p.respawnAt = 0;
      p.alive = false;
    }
    this.startRound(now);
    return true;
  }

  startRound(now) {
    const room = this.room;
    const mode = this.mode;
    this.round++;
    const freezeMs = (mode === 'tdm' || mode === 'gungame') ? Math.min(2500, C.FREEZE_MS) : C.FREEZE_MS;
    this.phase = 'freeze';
    this.phaseEnd = now + freezeMs;
    this.lastWinner = null;
    room.grenades = [];
    room.smokes = [];
    this.participants = { A: 0, B: 0 };
    const idx = { A: 0, B: 0 };

    for (const p of room.players.values()) {
      if (!p.team) continue;
      if (!p.connected) {
        p.alive = false;
        p.inRound = false;
        continue;
      }
      const s = room.map.spawn(p.team, idx[p.team]++);
      const keep = this.round > 1 && p.alive && mode !== 'gungame';
      const ggW = mode === 'gungame' ? GUNGAME_LADDER[Math.min(p.ggTier || 0, GUNGAME_LADDER.length - 1)] : null;
      p.spawn(s, now, keep, !room.settings.economy, { mode, gungameWeapon: ggW });
      if (p.ai) p.ai.reset();
      this.participants[p.team]++;
      p.send({ t: 'spawn', x: s.x, y: s.y, z: s.z, yaw: s.yaw });
      room.sendSelf(p);
    }
    if (room.objective) {
      if (mode === 'tdm' || mode === 'gungame') room.objective.reset();
      else room.objective.onRoundStart(now);
    }
    room.broadcastRound(now);
    room.sendInfo();
  }

  endRound(winner, now, reason = 'elim') {
    this.lastWinner = winner;
    this.winReason = reason || 'elim';
    if (winner && this.mode !== 'tdm' && this.mode !== 'gungame') this.score[winner]++;
    this.payRound(winner);
    const winTarget = (this.mode === 'tdm' || this.mode === 'gungame')
      ? (this.score[winner] || 0)
      : (this.score[winner] || 0);
    const reachedTarget = winner && (
      (this.mode === 'tdm' || this.mode === 'gungame')
        ? reason === 'gungame' || reason === 'tdm_target' || reason === 'time'
        : winTarget >= this.room.settings.rounds
    );
    if (reachedTarget) {
      this.phase = 'matchEnd';
      this.matchWinner = winner;
      this.phaseEnd = now + C.MATCH_END_MS;
    } else {
      this.phase = 'roundEnd';
      this.phaseEnd = now + C.ROUND_END_MS;
    }
    this.room.broadcastRound(now);
    this.room.sendInfo();
  }

  payRound(winner) {
    const room = this.room;
    if (!room.settings.economy || this.oneSided() || this.mode === 'tdm' || this.mode === 'gungame') return;
    const other = (t) => (t === 'A' ? 'B' : 'A');
    const casualScale = this.mode === 'casual' ? 1.15 : 1;
    if (winner) {
      this.winStreak[winner]++;
      this.lossStreak[winner] = 0;
      this.winStreak[other(winner)] = 0;
      this.lossStreak[other(winner)] = Math.min(this.lossStreak[other(winner)] + 1, C.LOSS_MAX_STREAK);
    }
    for (const p of room.players.values()) {
      if (!p.team || !p.connected) continue;
      let amount;
      let kind;
      if (winner === p.team) {
        const bonusRounds = Math.min(this.winStreak[p.team] - 1, C.WIN_STREAK_MAX);
        amount = Math.round((C.WIN_BONUS + C.WIN_STREAK_STEP * bonusRounds) * casualScale);
        kind = 'win';
      } else {
        const ls = winner ? this.lossStreak[p.team] : 1;
        amount = Math.round((C.LOSS_BASE + C.LOSS_STEP * Math.max(0, ls - 1)) * casualScale);
        kind = 'loss';
      }
      p.addMoney(amount);
      p.send({ t: 'reward', amount, kind, streak: kind === 'win' ? this.winStreak[p.team] : this.lossStreak[p.team] });
      room.sendSelf(p);
    }
  }

  onModeKill(killer, victim, w, now) {
    if (this.phase !== 'live') return;
    const mode = this.mode;
    if (mode === 'tdm') {
      if (killer && killer !== victim && killer.team && killer.team !== victim.team) {
        this.score[killer.team]++;
      }
      victim.respawnAt = now + 2400;
      const target = (this.room.settings && Number.isInteger(this.room.settings.tdmTarget)) ? this.room.settings.tdmTarget : 25;
      if (!this.oneSided() && killer && killer.team && this.score[killer.team] >= target) {
        this.endRound(killer.team, now, 'tdm_target');
      } else {
        this.room.broadcastRound(now);
      }
      return;
    }

    if (mode === 'gungame') {
      victim.respawnAt = now + 2000;
      if (killer && killer !== victim && killer.team && killer.team !== victim.team) {
        const expectedW = GUNGAME_LADDER[Math.min(killer.ggTier, GUNGAME_LADDER.length - 1)];
        if (w && (w.id === expectedW || w.id === 'frag')) {
          killer.ggTier++;
          this.score[killer.team] = Math.max(this.score[killer.team], killer.ggTier);
          if (killer.ggTier >= GUNGAME_LADDER.length) {
            this.endRound(killer.team, now, 'gungame');
            return;
          }
          const nextW = GUNGAME_LADDER[killer.ggTier];
          killer.owned = nextW === 'knife' ? ['knife'] : [nextW, 'knife'];
          killer.ammo = freshAmmo();
          switchWeapon(this.room, killer, nextW, now);
          killer.send({ t: 'notice', code: 'gg_tier', msg: `Lên cấp súng (${killer.ggTier + 1}/${GUNGAME_LADDER.length}): ${nextW.toUpperCase()}` });
        }
      }
      this.room.broadcastRound(now);
      return;
    }

    this.checkElimination(now);
  }

  checkElimination(now) {
    if (this.phase !== 'live') return;
    if (this.mode === 'tdm' || this.mode === 'gungame') return;
    if (this.oneSided()) return;
    const a = this.aliveCount('A');
    const b = this.aliveCount('B');
    const obj = this.room.objective;
    if (obj && obj.isPlanted()) {
      if (b === 0) obj.triggerExplosion(now);
      return;
    }
    if (obj && (obj.state === 'exploded' || obj.state === 'defused')) return;
    if (a === 0 || b === 0) this.endRound(a > 0 ? 'A' : b > 0 ? 'B' : null, now, 'elim');
  }

  toLobby() {
    for (const p of this.room.players.values()) {
      p.alive = false;
      p.inRound = false;
      p.hasBomb = false;
      p.bombAction = '';
      p.bombProgress = 0;
      p.respawnAt = 0;
    }
    if (this.room.objective) this.room.objective.reset();
    this.phase = 'lobby';
    this.round = 0;
    this.room.sendInfo();
  }

  update(now) {
    const mode = this.mode;
    switch (this.phase) {
      case 'freeze':
        if (now >= this.phaseEnd) {
          this.phase = 'live';
          this.liveStartedAt = now;
          const roundSec = this.room.settings && Number.isInteger(this.room.settings.roundSec) ? this.room.settings.roundSec : Math.round(C.ROUND_MS / 1000);
          this.phaseEnd = now + roundSec * 1000;
          this.room.broadcastRound(now);
        }
        break;
      case 'live':
        if (mode === 'tdm' || mode === 'gungame') {
          let spawnedAny = false;
          for (const p of this.room.players.values()) {
            if (!p.alive && p.team && p.connected && p.respawnAt && now >= p.respawnAt) {
              const s = this.pickSafeSpawn(p.team, p.id);
              const ggW = mode === 'gungame' ? GUNGAME_LADDER[Math.min(p.ggTier || 0, GUNGAME_LADDER.length - 1)] : null;
              p.spawn(s, now, mode === 'tdm' && p.owned.length > 2, !this.room.settings.economy, { mode, gungameWeapon: ggW });
              if (p.ai) p.ai.reset();
              p.send({ t: 'spawn', x: s.x, y: s.y, z: s.z, yaw: s.yaw });
              this.room.sendSelf(p);
              spawnedAny = true;
            }
          }
          if (spawnedAny) this.room.sendInfo();
        }

        if (now >= this.phaseEnd) {
          const obj = this.room.objective;
          if (obj && obj.isPlanted()) {
            obj.triggerExplosion(now);
          } else if (mode === 'tdm' || mode === 'gungame') {
            const w = this.oneSided() ? null : (this.score.A > this.score.B ? 'A' : this.score.B > this.score.A ? 'B' : null);
            this.endRound(w, now, 'time');
          } else {
            this.endRound(this.oneSided() ? null : 'B', now, 'time');
          }
        }
        break;
      case 'roundEnd':
        if (now >= this.phaseEnd) this.startRound(now);
        break;
      case 'matchEnd':
        if (now >= this.phaseEnd) this.toLobby();
        break;
      default:
        break;
    }
  }
}

module.exports = { Match };
