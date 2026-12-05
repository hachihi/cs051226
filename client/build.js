'use strict';
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const args = process.argv.slice(2);
const minify = args.includes('--min');

const clientDir = __dirname;
const outDir = path.join(clientDir, 'dist');
fs.mkdirSync(outDir, { recursive: true });

esbuild.buildSync({
  entryPoints: [path.join(clientDir, 'src', 'main.js')],
  bundle: true,
  outfile: path.join(outDir, 'bundle.js'),
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify,
  sourcemap: minify ? false : 'inline',
  logLevel: 'info',
});
