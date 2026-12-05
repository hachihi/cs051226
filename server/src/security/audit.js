'use strict';

const MAX_EVENTS = 160;

class SecurityAudit {
  constructor() {
    this.events = [];
    this.totals = {
      speed_correct: 0,
      rapid_fire: 0,
      rate_limit: 0,
      invalid_buy: 0,
      bad_bomb: 0,
      bad_auth: 0,
    };
  }

  record(type, meta = {}) {
    if (!Object.prototype.hasOwnProperty.call(this.totals, type)) {
      this.totals[type] = 0;
    }
    this.totals[type]++;
    this.events.unshift({
      ts: Date.now(),
      type,
      ...meta,
    });
    if (this.events.length > MAX_EVENTS) this.events.length = MAX_EVENTS;
  }

  snapshot() {
    return {
      totals: { ...this.totals },
      recent: this.events.slice(0, 40),
    };
  }
}

const audit = new SecurityAudit();

module.exports = { SecurityAudit, audit };
