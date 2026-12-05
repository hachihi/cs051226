export class NetClient {
  constructor() {
    this.ws = null;
    this.handlers = new Map();
    this.connected = false;
    this.queue = [];
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  emit(type, payload) {
    const list = this.handlers.get(type);
    if (list) for (const fn of list) fn(payload);
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        while (this.queue.length) {
          ws.send(this.queue.shift());
        }
        this.emit('open', {});
        resolve();
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!msg || typeof msg.t !== 'string') return;
        if (msg.t === 'sp') {
          this.send({ t: 'sq', ts: msg.ts });
          return;
        }
        this.emit(msg.t, msg);
      };

      ws.onclose = () => {
        this.connected = false;
        this.emit('close', {});
      };

      ws.onerror = (err) => {
        if (!this.connected) reject(err);
      };
    });
  }

  send(obj) {
    const raw = JSON.stringify(obj);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else {
      this.queue.push(raw);
      this.connect().catch(() => {});
    }
  }
}

export async function fetchRooms() {
  const res = await fetch('/api/rooms');
  return res.json();
}

export async function fetchProfile(id, name) {
  const q = new URLSearchParams({ id, name: name || 'Chiến binh' });
  const res = await fetch(`/api/profile?${q.toString()}`);
  return res.json();
}

export async function recordMatchApi(payload) {
  const res = await fetch('/api/matches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function fetchMapData(mapId) {
  const res = await fetch(`/assets/maps/${encodeURIComponent(mapId)}.json`);
  if (!res.ok) throw new Error(`Không tải được bản đồ ${mapId}`);
  return res.json();
}
