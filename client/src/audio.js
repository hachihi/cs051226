class SoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuf = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playShot(weaponId = 'rifle', dist = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const gainScale = Math.max(0.03, 1 / (1 + dist * 0.09));
    const now = ctx.currentTime;

    if (weaponId === 'knife') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(1400, now);
      filt.frequency.exponentialRampToValueAtTime(450, now + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18 * gainScale, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(filt).connect(g).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.13);
      return;
    }

    const dur = weaponId === 'sniper' || weaponId === 'shotgun' || weaponId === 'autoshotgun' ? 0.24 : 0.13;
    const freq = weaponId === 'sniper' ? 380 : weaponId === 'ak' ? 620 : weaponId === 'smg' ? 980 : 760;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(freq * 2.4, now);
    filt.frequency.exponentialRampToValueAtTime(180, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32 * gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(weaponId === 'sniper' ? 140 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.28 * gainScale, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(og).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playHit(head = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = head ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(head ? 1320 : 640, now);
    osc.frequency.exponentialRampToValueAtTime(head ? 880 : 320, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(head ? 0.24 : 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playReload() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [offset, freq] of [[0, 520], [0.18, 760]]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + offset);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.06, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    }
  }

  playStep() {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 320;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.07);
  }

  playBoom(dist = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const scale = Math.max(0.08, 1 / (1 + dist * 0.05));
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(520, now);
    filt.frequency.exponentialRampToValueAtTime(60, now + 0.65);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55 * scale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.72);
  }

  playBeep(freq = 1100) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }
}

export const sound = new SoundEngine();
