import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { bukaDb, meta } from './db.js';
import { sinkron, status as statusSinkron, jumlahTertunda } from './sinkron.js';
import { setPemicuSinkron } from './data.js';
import { debounce, esc, relatif } from './util.js';
import { halSaldo } from './hal-saldo.js';
import { halTransaksi } from './hal-transaksi.js';
import { halForm } from './hal-form.js';
import { halProyek } from './hal-proyek.js';
import { halSinkron } from './hal-sinkron.js';
import { halLogin } from './hal-login.js';
import { halPemilik } from './hal-pemilik.js';

const HALAMAN = {
  saldo: halSaldo, transaksi: halTransaksi, form: halForm,
  proyek: halProyek, sinkron: halSinkron, login: halLogin, pemilik: halPemilik,
};

function rute() {
  const h = location.hash.replace(/^#\/?/, '') || 'saldo';
  const [nama, qs] = h.split('?');
  return { nama: HALAMAN[nama] ? nama : 'saldo', param: Object.fromEntries(new URLSearchParams(qs || '')) };
}
export function ke(hash) { location.hash = hash; }

let renderKe = 0;
async function render() {
  const { nama, param } = rute();
  const masuk = (await meta.get('token')) || (await meta.get('mode')) === 'lokal';
  if (!masuk && nama !== 'login') return ke('#/login');
  document.body.classList.toggle('tanpa-nav', nama === 'login');
  document.querySelectorAll('.navbawah a').forEach(a => a.classList.toggle('aktif', a.dataset.hal === (nama === 'form' ? '' : nama)));
  const id = ++renderKe;
  const isi = document.getElementById('isi');
  try {
    await HALAMAN[nama](isi, param, () => id === renderKe);
  } catch (e) {
    console.error(e);
    isi.innerHTML = `<div class="alert alert-danger m-3">Terjadi kesalahan: ${esc(e.message)}</div>`;
  }
  perbaruiChip();
}

// ------------------------------------------------------------------ chip status sinkron di header
async function perbaruiChip() {
  const el = document.getElementById('chipSinkron');
  if (!el) return;
  if (!(await meta.get('token'))) {
    if ((await meta.get('mode')) === 'lokal') { el.className = 'chip-sinkron offline'; el.innerHTML = '<span class="titik"></span>Tanpa server'; }
    else el.innerHTML = '';
    return;
  }
  const s = statusSinkron;
  const { tertunda, gagal } = await jumlahTertunda();
  let kelas = 'ok', teks = 'Tersinkron';
  if (s.berjalan) { kelas = 'jalan'; teks = 'Menyinkron…'; }
  else if (s.perluLogin) { kelas = 'galat'; teks = 'Login ulang'; }
  else if (gagal) { kelas = 'galat'; teks = `${gagal} gagal`; }
  else if (s.online === false) { kelas = 'offline'; teks = tertunda ? `Offline · ${tertunda} tertunda` : 'Offline'; }
  else if (s.galat) { kelas = 'galat'; teks = 'Gagal sinkron'; }
  else if (tertunda) { kelas = 'tunda'; teks = `${tertunda} tertunda`; }
  el.className = 'chip-sinkron ' + kelas;
  el.innerHTML = `<span class="titik"></span>${esc(teks)}`;
  el.title = 'Terakhir sinkron: ' + relatif(await meta.get('terakhir_sinkron'));
}
window.addEventListener('sinkron-status', perbaruiChip);
window.addEventListener('data-berubah', perbaruiChip);

// ------------------------------------------------------------------ mulai
async function mulai() {
  document.getElementById('app').innerHTML = `
    <header class="appbar">
      <a href="#/saldo" class="judul">Profin</a>
      <button id="chipSinkron" class="chip-sinkron" type="button"></button>
    </header>
    <main id="isi"><div class="text-center text-muted py-5">Memuat…</div></main>
    <nav class="navbawah">
      <a href="#/saldo" data-hal="saldo"><span class="ikon">▦</span>Saldo</a>
      <a href="#/transaksi" data-hal="transaksi"><span class="ikon">☰</span>Transaksi</a>
      <a href="#/form" data-hal="" class="tambah"><span class="ikon">＋</span></a>
      <a href="#/proyek" data-hal="proyek"><span class="ikon">◫</span>Proyek</a>
      <a href="#/sinkron" data-hal="sinkron"><span class="ikon">⟳</span>Sinkron</a>
    </nav>`;
  document.getElementById('chipSinkron').addEventListener('click', () => {
    if (statusSinkron.perluLogin) ke('#/login');
    else { sinkron(); if (rute().nama !== 'sinkron') ke('#/sinkron'); }
  });

  await bukaDb();
  if (!(await meta.get('server_url'))) await meta.set('server_url', 'https://omniapp.my.id/profin');

  // Sinkron otomatis: setelah ada perubahan, saat aplikasi dibuka lagi, saat internet kembali, dan tiap 3 menit
  setPemicuSinkron(debounce(() => sinkron(), 2500));
  if (Capacitor.isNativePlatform()) {
    App.addListener('resume', () => sinkron());
    App.addListener('backButton', () => {
      if (rute().nama === 'saldo' || rute().nama === 'login') App.exitApp();
      else history.back();
    });
  }
  Network.addListener('networkStatusChange', s => { if (s.connected) sinkron(); });
  setInterval(() => { if (document.visibilityState === 'visible') sinkron(); }, 180000);

  window.addEventListener('hashchange', render);
  window.addEventListener('sinkron-status', e => {
    // Setelah sinkron selesai, segarkan halaman daftar agar data terbaru tampil
    const hal = rute().nama;
    if (e.detail.berjalan) { if (hal === 'sinkron') render(); return; }
    if (hal === 'sinkron' || (e.detail.berubah > 0 && ['saldo', 'transaksi', 'proyek'].includes(hal))) render();
  });
  await render();
  if (await meta.get('token')) sinkron();
}

mulai().catch(e => {
  document.getElementById('app').innerHTML = `<div class="alert alert-danger m-3">Aplikasi gagal dimulai: ${esc(e.message)}</div>`;
});
