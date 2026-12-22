// Bundel kode aplikasi ke folder www/ (dipakai Capacitor)
import * as esbuild from 'esbuild';
import fs from 'node:fs';

fs.mkdirSync('www/vendor', { recursive: true });
await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: ['chrome89'],
  outfile: 'www/app.js',
  minify: true,
  legalComments: 'none',
});
fs.copyFileSync('node_modules/bootstrap/dist/css/bootstrap.min.css', 'www/vendor/bootstrap.min.css');
// sql.js hanya dipakai saat aplikasi dibuka di browser (uji coba); di Android memakai SQLite asli
fs.copyFileSync('node_modules/sql.js/dist/sql-wasm.js', 'www/vendor/sql-wasm.js');
fs.copyFileSync('node_modules/sql.js/dist/sql-wasm.wasm', 'www/vendor/sql-wasm.wasm');
console.log('Build selesai -> www/');
