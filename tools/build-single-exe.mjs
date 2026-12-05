import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const SERVER_MAPS_DIR = path.join(ROOT, 'server', 'src', 'maps');
const RELEASE_DIR = path.join(ROOT, 'release');
const TEMP_PAYLOAD = path.join(__dirname, '.generated-payload.cjs');
const TEMP_ENTRY = path.join(__dirname, '.generated-entry.cjs');

function findBun() {
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir() || '';
  const exe = process.platform === 'win32' ? 'bun.exe' : 'bun';
  const candidates = [
    process.env.BUN_BIN,
    'bun',
    '/usr/local/bin/bun',
    home ? path.join(home, '.bun', 'bin', exe) : '',
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'pipe' });
      return bin;
    } catch {
      // Thu candidate tiep theo
    }
  }
  return null;
}

function walkFiles(dir, baseDir = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(abs, baseDir, out);
    } else if (entry.isFile()) {
      out.push({ abs, rel: path.relative(baseDir, abs).split(path.sep).join('/') });
    }
  }
  return out;
}

function packFile(filesMap, urlPath, absPath) {
  const raw = fs.readFileSync(absPath);
  const gz = zlib.gzipSync(raw, { level: 9 });
  filesMap[urlPath] = gz.toString('base64');
  return raw.length;
}

function decodePngRgba(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.length < 33 || buf.subarray(0, 8).toString('hex') !== sig) return null;
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idats = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.subarray(off + 4, off + 8).toString('ascii');
    const data = buf.subarray(off + 8, off + 8 + len);
    off += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || data[12] !== 0) return null;
    } else if (type === 'IDAT') {
      idats.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (!width || !height || !idats.length) return null;
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    for (let i = 0; i < stride; i++) {
      const x = raw[pos++];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 0) cur[i] = x;
      else if (filter === 1) cur[i] = (x + a) & 0xff;
      else if (filter === 2) cur[i] = (x + b) & 0xff;
      else if (filter === 3) cur[i] = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) cur[i] = (x + paeth(a, b, c)) & 0xff;
      else return null;
    }
    for (let x = 0; x < width; x++) {
      const si = x * bpp;
      const di = (y * width + x) * 4;
      pixels[di] = cur[si];
      pixels[di + 1] = cur[si + 1];
      pixels[di + 2] = cur[si + 2];
      pixels[di + 3] = bpp === 4 ? cur[si + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, pixels };
}

function resizeRgba(src, targetSize) {
  const dst = new Uint8Array(targetSize * targetSize * 4);
  for (let y = 0; y < targetSize; y++) {
    const sy = ((y + 0.5) * src.height) / targetSize - 0.5;
    const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(src.height - 1, y0 + 1));
    const fy = Math.max(0, sy - y0);
    for (let x = 0; x < targetSize; x++) {
      const sx = ((x + 0.5) * src.width) / targetSize - 0.5;
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(src.width - 1, x0 + 1));
      const fx = Math.max(0, sx - x0);
      const di = (y * targetSize + x) * 4;
      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      for (let c = 0; c < 4; c++) {
        const top = src.pixels[i00 + c] * (1 - fx) + src.pixels[i10 + c] * fx;
        const bot = src.pixels[i01 + c] * (1 - fx) + src.pixels[i11 + c] * fx;
        dst[di + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return dst;
}

function encodeIcoBmp(rgba, size) {
  const headerSize = 40;
  const pixelBytes = size * size * 4;
  const maskRow = Math.ceil(size / 32) * 4;
  const maskBytes = maskRow * size;
  const buf = Buffer.alloc(headerSize + pixelBytes + maskBytes);
  buf.writeUInt32LE(headerSize, 0);
  buf.writeInt32LE(size, 4);
  buf.writeInt32LE(size * 2, 8);
  buf.writeUInt16LE(1, 12);
  buf.writeUInt16LE(32, 14);
  buf.writeUInt32LE(0, 16);
  buf.writeUInt32LE(pixelBytes + maskBytes, 20);
  let p = headerSize;
  for (let y = size - 1; y >= 0; y--) {
    for (let x = 0; x < size; x++) {
      const si = (y * size + x) * 4;
      buf[p++] = rgba[si + 2];
      buf[p++] = rgba[si + 1];
      buf[p++] = rgba[si];
      buf[p++] = rgba[si + 3];
    }
  }
  return buf;
}

function buildIcoFromPng(pngBuf) {
  const decoded = decodePngRgba(pngBuf);
  if (!decoded) return null;
  const sizes = [256, 128, 64, 48, 32, 16];
  const entries = sizes.map((sz) => ({ size: sz, data: encodeIcoBmp(resizeRgba(decoded, sz), sz) }));
  const dirSize = 6 + entries.length * 16;
  const total = dirSize + entries.reduce((s, e) => s + e.data.length, 0);
  const out = Buffer.alloc(total);
  out.writeUInt16LE(0, 0);
  out.writeUInt16LE(1, 2);
  out.writeUInt16LE(entries.length, 4);
  let dataOff = dirSize;
  entries.forEach((e, idx) => {
    const eo = 6 + idx * 16;
    out[eo] = e.size >= 256 ? 0 : e.size;
    out[eo + 1] = e.size >= 256 ? 0 : e.size;
    out[eo + 2] = 0;
    out[eo + 3] = 0;
    out.writeUInt16LE(1, eo + 4);
    out.writeUInt16LE(32, eo + 6);
    out.writeUInt32LE(e.data.length, eo + 8);
    out.writeUInt32LE(dataOff, eo + 12);
    e.data.copy(out, dataOff);
    dataOff += e.data.length;
  });
  return out;
}

function ensureWindowsIcon(logoPngPath, winIconPath, buildPngPath) {
  if (!fs.existsSync(logoPngPath)) return fs.existsSync(winIconPath) ? winIconPath : null;
  fs.mkdirSync(path.dirname(winIconPath), { recursive: true });
  if (buildPngPath && (!fs.existsSync(buildPngPath) || fs.statSync(buildPngPath).size === 0)) {
    fs.copyFileSync(logoPngPath, buildPngPath);
  }
  if (!fs.existsSync(winIconPath) || fs.statSync(winIconPath).size === 0) {
    const ico = buildIcoFromPng(fs.readFileSync(logoPngPath));
    if (ico) {
      fs.writeFileSync(winIconPath, ico);
      console.log(`[build-exe] Generated ${path.relative(ROOT, winIconPath)} from ${path.relative(ROOT, logoPngPath)}`);
    }
  }
  return fs.existsSync(winIconPath) ? winIconPath : null;
}

function resolveTargets(args) {
  if (args.includes('--all')) {
    return [
      { id: 'linux-x64', bunTarget: 'bun-linux-x64', file: 'AHIHI-CS' },
      { id: 'windows-x64', bunTarget: 'bun-windows-x64', file: 'AHIHI-CS.exe' },
    ];
  }
  const list = [];
  if (args.includes('--win')) {
    list.push({ id: 'windows-x64', bunTarget: 'bun-windows-x64', file: 'AHIHI-CS.exe' });
  }
  if (args.includes('--linux')) {
    list.push({ id: 'linux-x64', bunTarget: 'bun-linux-x64', file: 'AHIHI-CS' });
  }
  if (args.includes('--mac')) {
    const bunTarget = process.arch === 'arm64' ? 'bun-darwin-arm64' : 'bun-darwin-x64';
    list.push({ id: 'macos', bunTarget, file: 'AHIHI-CS-mac' });
  }
  if (list.length > 0) return list;

  if (process.platform === 'win32') {
    return [{ id: 'windows-x64', bunTarget: null, file: 'AHIHI-CS.exe' }];
  }
  if (process.platform === 'darwin') {
    return [{ id: 'macos', bunTarget: null, file: 'AHIHI-CS-mac' }];
  }
  return [{ id: 'linux-x64', bunTarget: null, file: 'AHIHI-CS' }];
}

function main() {
  const bunBin = findBun();
  if (!bunBin) {
    console.error('[build-exe] Khong tim thay Bun runtime. Hay cai Bun tu https://bun.sh hoac dung build-installer.bat (Electron Portable).');
    process.exit(1);
  }

  console.log('[build-exe] 1/4 Building client bundle...');
  execFileSync(process.execPath, [path.join(CLIENT_DIR, 'build.js'), '--min'], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  console.log('[build-exe] 2/4 Packing embedded assets and maps...');
  const files = {};
  let rawBytes = 0;

  rawBytes += packFile(files, '/index.html', path.join(CLIENT_DIR, 'index.html'));
  rawBytes += packFile(files, '/style.css', path.join(CLIENT_DIR, 'style.css'));

  for (const item of walkFiles(path.join(CLIENT_DIR, 'dist'))) {
    if (item.rel.endsWith('.map')) continue;
    rawBytes += packFile(files, '/dist/' + item.rel, item.abs);
  }

  for (const item of walkFiles(path.join(CLIENT_DIR, 'assets'))) {
    rawBytes += packFile(files, '/assets/' + item.rel, item.abs);
  }

  const maps = {};
  const clientMapsDir = path.join(CLIENT_DIR, 'assets', 'maps');
  const mapNames = new Set();
  for (const dir of [SERVER_MAPS_DIR, clientMapsDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const fname of fs.readdirSync(dir)) {
      if (fname.endsWith('.json') && fname !== 'catalog.json') mapNames.add(fname);
    }
  }
  for (const fname of [...mapNames].sort()) {
    const id = fname.slice(0, -5);
    let parsed = null;
    for (const candidate of [path.join(SERVER_MAPS_DIR, fname), path.join(clientMapsDir, fname)]) {
      try {
        if (!fs.existsSync(candidate)) continue;
        const raw = fs.readFileSync(candidate, 'utf8');
        if (raw && raw.trim()) {
          parsed = JSON.parse(raw);
          break;
        }
      } catch {
        // Try fallback location
      }
    }
    if (!parsed) throw new Error(`[build-exe] Invalid or empty map JSON: ${fname}`);
    maps[id] = parsed;
  }

  console.log(`[build-exe] Packed ${Object.keys(files).length} static files (${(rawBytes / (1024 * 1024)).toFixed(2)} MB raw) + ${Object.keys(maps).length} maps.`);

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const payload = { maps, files };
  fs.writeFileSync(TEMP_PAYLOAD, 'module.exports = ' + JSON.stringify(payload) + ';\n', 'utf8');
  fs.writeFileSync(
    TEMP_ENTRY,
    "'use strict';\nconst payload = require('./.generated-payload.cjs');\nrequire('./standalone-runtime.cjs').runStandalone(payload);\n",
    'utf8'
  );

  const targets = resolveTargets(process.argv.slice(2));
  const winIconPath = ensureWindowsIcon(
    path.join(CLIENT_DIR, 'assets', 'logo.png'),
    path.join(CLIENT_DIR, 'build', 'icon.ico'),
    path.join(CLIENT_DIR, 'build', 'icon.png')
  );
  try {
    console.log(`[build-exe] 3/4 Compiling ${targets.length} single-file executable(s) with Bun...`);
    for (const t of targets) {
      const outPath = path.join(RELEASE_DIR, t.file);
      const args = ['build', TEMP_ENTRY, '--compile', '--minify'];
      if (t.bunTarget) args.push(`--target=${t.bunTarget}`);
      if (t.id === 'windows-x64') {
        if (process.platform === 'win32') {
          if (winIconPath && fs.existsSync(winIconPath)) {
            args.push(`--windows-icon=${winIconPath}`);
            console.log(`[build-exe] Embedding Windows icon: ${path.relative(ROOT, winIconPath)}`);
          }
          args.push(
            '--windows-title=AHIHI CS',
            '--windows-publisher=AHIHI',
            '--windows-version=0.11.0.0',
            '--windows-description=AHIHI CS - 3D Tactical FPS'
          );
        } else if (winIconPath && fs.existsSync(winIconPath)) {
          console.log('[build-exe] Note: Bun chi ho tro nhung --windows-icon khi chay tren Windows (chay build-single-exe.bat tren Windows de gan icon cho .exe).');
        }
      }
      args.push('--outfile', outPath);
      console.log(`[build-exe] -> ${t.file} (${t.bunTarget || 'host'})`);
      execFileSync(bunBin, args, { cwd: ROOT, stdio: 'inherit' });
      const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
      console.log(`[build-exe] Built ${path.relative(ROOT, outPath)} (${sizeMb} MB)`);
    }
    console.log('[build-exe] 4/4 Done!');
  } finally {
    if (fs.existsSync(TEMP_PAYLOAD)) fs.unlinkSync(TEMP_PAYLOAD);
    if (fs.existsSync(TEMP_ENTRY)) fs.unlinkSync(TEMP_ENTRY);
  }
}

main();
