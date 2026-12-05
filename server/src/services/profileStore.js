'use strict';
const fs = require('fs');
const path = require('path');
const { cleanName } = require('../security/validate');

const DATA_DIR = process.env.HACHIHI_DATA_DIR
  ? path.resolve(process.env.HACHIHI_DATA_DIR)
  : path.resolve(__dirname, '..', '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'profiles.json');
const MAX_HISTORY = 30;

function cleanKey(raw) {
  if (typeof raw !== 'string') return 'guest';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36);
  return cleaned || 'guest';
}

function levelForXp(xp) {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 120)) + 1);
}

function defaultProfile(key, name = 'Chiến binh') {
  return {
    id: key,
    name: cleanName(name) || 'Chiến binh',
    avatar: 'tac-01',
    xp: 0,
    level: 1,
    matches: 0,
    wins: 0,
    losses: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    headshots: 0,
    shotsFired: 0,
    shotsHit: 0,
    damageDealt: 0,
    achievements: [],
    matchHistory: [],
    loadout: {
      operatorVariant: 0,
      weaponFinish: 'default',
      favoriteWeapon: 'rifle',
    },
    updatedAt: Date.now(),
  };
}

class ProfileStore {
  constructor(filePath = STORE_FILE) {
    this.filePath = filePath;
    this.profiles = new Map();
    this._loaded = false;
  }

  _ensureLoaded() {
    if (this._loaded) return;
    this._loaded = true;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (raw && typeof raw === 'object') {
          for (const [k, v] of Object.entries(raw)) {
            if (v && typeof v === 'object') this.profiles.set(cleanKey(k), v);
          }
        }
      }
    } catch {
      // Nếu file hỏng hoặc chưa có, khởi tạo rỗng an toàn
    }
  }

  _persist() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const obj = Object.fromEntries(this.profiles.entries());
      fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8');
    } catch {
      // Bỏ qua lỗi ghi đĩa trong môi trường chỉ đọc
    }
  }

  getProfile(rawKey, fallbackName) {
    this._ensureLoaded();
    const key = cleanKey(rawKey);
    let p = this.profiles.get(key);
    if (!p) {
      p = defaultProfile(key, fallbackName);
      this.profiles.set(key, p);
      this._persist();
    }
    return { ...p, level: levelForXp(p.xp) };
  }

  updateProfile(rawKey, patch = {}) {
    this._ensureLoaded();
    const key = cleanKey(rawKey);
    const cur = this.profiles.get(key) || defaultProfile(key);
    if (typeof patch.name === 'string') {
      const n = cleanName(patch.name);
      if (n) cur.name = n;
    }
    if (typeof patch.avatar === 'string') {
      cur.avatar = patch.avatar.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || cur.avatar;
    }
    if (patch.loadout && typeof patch.loadout === 'object') {
      const v = Number(patch.loadout.operatorVariant);
      if (Number.isInteger(v) && v >= 0 && v <= 2) cur.loadout.operatorVariant = v;
      if (typeof patch.loadout.weaponFinish === 'string') {
        const wf = patch.loadout.weaponFinish.replace(/[^a-z0-9_-]/g, '');
        if (['default', 'desert', 'cobalt', 'carbon', 'gold'].includes(wf)) cur.loadout.weaponFinish = wf;
      }
      if (typeof patch.loadout.favoriteWeapon === 'string') {
        cur.loadout.favoriteWeapon = patch.loadout.favoriteWeapon.replace(/[^a-z0-9_]/g, '').slice(0, 20);
      }
    }
    cur.updatedAt = Date.now();
    this.profiles.set(key, cur);
    this._persist();
    return { ...cur, level: levelForXp(cur.xp) };
  }

  recordMatch(rawKey, summary = {}) {
    this._ensureLoaded();
    const key = cleanKey(rawKey);
    const cur = this.profiles.get(key) || defaultProfile(key, summary.name);

    const kills = Math.max(0, Math.min(200, Number(summary.kills) || 0));
    const deaths = Math.max(0, Math.min(200, Number(summary.deaths) || 0));
    const assists = Math.max(0, Math.min(200, Number(summary.assists) || 0));
    const headshots = Math.max(0, Math.min(kills, Number(summary.headshots) || 0));
    const shotsFired = Math.max(0, Math.min(10000, Number(summary.shotsFired) || 0));
    const shotsHit = Math.max(0, Math.min(shotsFired || 1000, Number(summary.shotsHit) || 0));
    const damageDealt = Math.max(0, Math.min(50000, Number(summary.damageDealt) || 0));
    const won = !!summary.won;
    const mode = typeof summary.mode === 'string' ? summary.mode.slice(0, 20) : 'competitive';
    const map = typeof summary.map === 'string' ? summary.map.slice(0, 24) : 'warehouse';

    cur.matches += 1;
    if (won) cur.wins += 1;
    else if (summary.draw !== true) cur.losses += 1;
    cur.kills += kills;
    cur.deaths += deaths;
    cur.assists += assists;
    cur.headshots += headshots;
    cur.shotsFired += shotsFired;
    cur.shotsHit += shotsHit;
    cur.damageDealt += damageDealt;

    const gainedXp = 40 + (won ? 85 : 25) + kills * 18 + assists * 8 + headshots * 10;
    cur.xp += gainedXp;
    cur.level = levelForXp(cur.xp);

    const unlock = (id) => {
      if (!cur.achievements.includes(id)) cur.achievements.push(id);
    };
    if (cur.kills >= 1) unlock('first_blood');
    if (cur.matches >= 10) unlock('veteran_10');
    if (cur.headshots >= 10) unlock('sharpshooter_10hs');
    if (cur.wins >= 5) unlock('winner_5');
    if (mode === 'tdm' && kills >= 15) unlock('tdm_ace');
    if (mode === 'gungame' && won) unlock('gungame_master');

    cur.matchHistory.unshift({
      ts: Date.now(),
      map,
      mode,
      won,
      kills,
      deaths,
      assists,
      headshots,
      scoreA: Number(summary.scoreA) || 0,
      scoreB: Number(summary.scoreB) || 0,
      xp: gainedXp,
    });
    if (cur.matchHistory.length > MAX_HISTORY) cur.matchHistory.length = MAX_HISTORY;
    cur.updatedAt = Date.now();

    this.profiles.set(key, cur);
    this._persist();
    return { profile: { ...cur }, gainedXp };
  }
}

const profileStore = new ProfileStore();

module.exports = { ProfileStore, profileStore, levelForXp, cleanKey };
