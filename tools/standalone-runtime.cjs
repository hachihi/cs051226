'use strict';
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.ktx2': 'image/ktx2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

function openBrowser(url) {
  try {
    let cmd;
    let args;
    if (process.platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Người dùng có thể mở URL thủ công từ cửa sổ console nếu môi trường không có trình duyệt
  }
}

function createStaticHandler(encodedFiles) {
  const decodedCache = new Map();

  function getFile(urlPath) {
    let clean = '/';
    try {
      clean = decodeURIComponent((urlPath || '/').split('?')[0]);
    } catch {
      return null;
    }
    if (clean === '/' || clean === '') clean = '/index.html';
    if (!Object.prototype.hasOwnProperty.call(encodedFiles, clean)) return null;

    let entry = decodedCache.get(clean);
    if (!entry) {
      const gzBuf = Buffer.from(encodedFiles[clean], 'base64');
      const buf = zlib.gunzipSync(gzBuf);
      const ext = path.extname(clean).toLowerCase();
      entry = {
        buf,
        mime: MIME_TYPES[ext] || 'application/octet-stream',
      };
      decodedCache.set(clean, entry);
    }
    return entry;
  }

  return function mountStatic(app) {
    app.get('/', (_req, res) => {
      const file = getFile('/index.html');
      if (!file) return res.status(404).send('Not found');
      res.set('Content-Type', file.mime);
      res.set('Cache-Control', 'no-store');
      return res.send(file.buf);
    });

    app.get('/style.css', (_req, res) => {
      const file = getFile('/style.css');
      if (!file) return res.status(404).send('Not found');
      res.set('Content-Type', file.mime);
      res.set('Cache-Control', 'no-store');
      return res.send(file.buf);
    });

    app.use('/dist', (req, res, next) => {
      const file = getFile('/dist' + req.path);
      if (!file) return next();
      res.set('Content-Type', file.mime);
      res.set('Cache-Control', 'public, max-age=3600');
      return res.send(file.buf);
    });

    app.use('/assets', (req, res, next) => {
      const file = getFile('/assets' + req.path);
      if (!file) return next();
      res.set('Content-Type', file.mime);
      res.set('Cache-Control', 'public, max-age=300');
      return res.send(file.buf);
    });
  };
}

function runStandalone(payload) {
  if (!payload || !payload.maps || !payload.files) {
    throw new Error('Du lieu dong goi standalone khong hop le.');
  }

  // Nạp bản đồ và thư mục lưu hồ sơ trước khi require server.js
  globalThis.__HACHIHI_EMBEDDED_MAPS__ = payload.maps;
  if (!process.env.HACHIHI_DATA_DIR) {
    process.env.HACHIHI_DATA_DIR = path.join(os.homedir(), '.ahihi-cs');
  }

  const { start } = require('../server/server');
  const requestedPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 3000;
  const port = Number.isFinite(requestedPort) && requestedPort >= 0 ? requestedPort : 3000;

  const instance = start(port, {
    fallbackOnBusy: process.env.PORT === undefined,
    mountStatic: createStaticHandler(payload.files),
    onListening: (actualPort) => {
      const url = `http://127.0.0.1:${actualPort}`;
      console.log('');
      console.log('==================================================');
      console.log('  AHIHI CS (Standalone 1-File)');
      console.log(`  Dang chay tai: ${url}`);
      console.log('  Giu cua so nay mo trong khi choi game.');
      console.log('==================================================');
      console.log('');
      if (process.env.HACHIHI_NO_OPEN !== '1') {
        openBrowser(url);
      }
    },
  });

  const shutdown = () => {
    try { instance.stop(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return instance;
}

module.exports = { runStandalone };
