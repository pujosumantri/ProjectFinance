import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { db, meta, kosongkanDb } from './db.js';
import { panggil, rapikanUrl } from './api.js';
import { sinkron, status, jumlahTertunda, unduhSemuaLampiran } from './sinkron.js';
import { userSaya, daftarGagal, cobaLagi, buangPerubahan } from './data.js';
import { simpanDanBagikanBackup } from './berkas.js';
import { eksporCadangan, imporCadangan } from './cadangan.js';
import { esc, relatif, toast, konfirmasi, tglIndo } from './util.js';

export async function halSinkron(isi) {
  if ((await meta.get('mode')) === 'lokal') return halLokal(isi);
  const me = await userSaya();
  const [server, terakhir, { tertunda, gagal }, gagalList, simpanLamp, pulih] = await Promise.all([
    meta.get('server_url'), meta.get('terakhir_sinkron'), jumlahTertunda(), daftarGagal(),
    meta.get('simpan_lampiran', '1'), meta.json('pulih_terakhir'),
  ]);
  const jml = await db.get(`SELECT (SELECT COUNT(*) FROM proyek WHERE _hapus = 0) AS proyek,
    (SELECT COUNT(*) FROM transaksi WHERE _hapus = 0) AS trx,
    (SELECT COUNT(*) FROM lampiran WHERE _hapus = 0) AS lamp,
    (SELECT COUNT(*) FROM lampiran WHERE _hapus = 0 AND _file IS NOT NULL AND _file != '-') AS lamp_hp`);
  let versi = '';
  try { if (Capacitor.isNativePlatform()) versi = (await App.getInfo()).version; } catch (e) { /* abaikan */ }

  const kondisi = status.berjalan ? ['info', 'Sedang menyinkronkan… ' + esc(status.progres)]
    : status.perluLogin ? ['danger', 'Sesi login di server sudah tidak berlaku. Login ulang untuk melanjutkan sinkron (data di HP tetap aman).']
    : status.online === false ? ['secondary', 'Server tidak bisa dihubungi. Anda tetap bisa mencatat transaksi; data dikirim otomatis saat server kembali.']
    : status.galat ? ['warning', 'Sinkron terakhir gagal: ' + esc(status.galat)]
    : ['success', 'Data di HP sudah sama dengan server.'];

  isi.innerHTML = `
    <div class="hal">
      <h1 class="h5 mb-3">Sinkronisasi</h1>
      <div class="alert alert-${kondisi[0]} py-2 small">${kondisi[1]}</div>
      ${status.perluLogin ? '<a href="#/login" class="btn btn-danger w-100 mb-3">Login ulang</a>' : ''}

      <div class="kartu-info mb-3">
        <div><span>Terakhir sinkron</span><b>${relatif(terakhir)}</b></div>
        <div><span>Belum terkirim</span><b class="${tertunda ? 'text-warning' : ''}">${tertunda}</b></div>
        <div><span>Gagal</span><b class="${gagal ? 'text-danger' : ''}">${gagal}</b></div>
        <div><span>Data di HP</span><b>${jml.proyek} proyek · ${jml.trx} trx</b></div>
        <div><span>Lampiran di HP</span><b>${jml.lamp_hp}/${jml.lamp}</b></div>
      </div>
      <button id="btnSinkron" class="btn btn-primary w-100 mb-3" ${status.berjalan ? 'disabled' : ''}>⟳ Sinkron sekarang</button>

      ${pulih ? `<div class="alert alert-info py-2 small">Pemulihan terakhir: ${pulih.jumlah} data dikirim ulang dari HP ke server (${relatif(pulih.waktu)}).</div>` : ''}

      ${gagalList.length ? `<h2 class="h6 mt-3">Data gagal sinkron</h2>
        ${gagalList.map(g => `<div class="kartu-gagal" data-t="${g.tabel}" data-u="${g.uuid}">
          <div><b>${esc(g.judul)}</b><div class="small text-danger">${esc(g.alasan || '')}</div></div>
          <div class="d-flex gap-1 mt-1">
            <button class="btn btn-sm btn-outline-primary" data-aksi="ulang">Coba lagi</button>
            <button class="btn btn-sm btn-outline-danger" data-aksi="buang">${g.rev ? 'Pakai versi server' : 'Hapus dari HP'}</button>
          </div></div>`).join('')}` : ''}

      <h2 class="h6 mt-4">Lampiran</h2>
      <div class="form-check form-switch mb-2">
        <input class="form-check-input" type="checkbox" id="simpanLamp" ${simpanLamp === '1' ? 'checked' : ''}>
        <label class="form-check-label" for="simpanLamp">Simpan salinan foto/PDF lampiran di HP</label>
      </div>
      <button id="btnUnduhLamp" class="btn btn-outline-secondary btn-sm mb-3">Unduh semua lampiran sekarang</button>

      ${me.role === 'admin' ? `
      <h2 class="h6 mt-3">Backup penuh (admin)</h2>
      <p class="small text-muted mb-2">Mengunduh backup lengkap dari server (termasuk user & hak akses), lalu bisa disimpan ke Google Drive/WhatsApp. Simpan di luar server agar aman dari ransomware.</p>
      <button id="btnBackup" class="btn btn-outline-primary btn-sm mb-3">⬇ Unduh backup penuh ke HP</button>` : ''}

      <h2 class="h6 mt-3">Data</h2>
      ${me.role === 'admin' ? '<a href="#/pemilik" class="btn btn-outline-secondary btn-sm mb-2">Pemilik Modal</a>' : ''}
      ${tombolCadangan()}

      <h2 class="h6 mt-3">Server</h2>
      <form id="frmServer" class="d-flex gap-2 mb-1">
        <input type="url" name="url" class="form-control form-control-sm" value="${esc(server)}">
        <button class="btn btn-sm btn-outline-secondary">Simpan</button>
      </form>
      <p class="small text-muted">Ganti alamat ini bila server pindah (mis. VPS baru). Data HP akan dikirim ulang ke server baru setelah login.</p>

      <h2 class="h6 mt-3">Akun</h2>
      <p class="small mb-2">${esc(me.nama)} (${esc(me.username || '')}) · ${me.role === 'admin' ? 'Admin' : 'User'}</p>
      <button id="btnKeluar" class="btn btn-outline-danger btn-sm">Keluar & hapus data dari HP</button>
      <p class="small text-muted mt-4 mb-0">Profin ${esc(versi)}</p>
    </div>`;

  pasangCadangan(isi, () => halSinkron(isi));
  isi.querySelector('#btnSinkron').onclick = async () => {
    const r = await sinkron();
    if (r.ok) toast(r.pulih ? `Server dipulihkan: ${r.pulih} data dikirim dari HP.` : 'Sinkron selesai.', 'success');
    else if (r.galat) toast(r.galat.message, 'danger');
  };
  isi.querySelectorAll('.kartu-gagal button').forEach(b => b.onclick = async () => {
    const k = b.closest('.kartu-gagal');
    if (b.dataset.aksi === 'ulang') { await cobaLagi(k.dataset.t, k.dataset.u); sinkron(); }
    else if (await konfirmasi('Buang perubahan di HP ini?')) { await buangPerubahan(k.dataset.t, k.dataset.u); sinkron(); }
    halSinkron(isi);
  });
  isi.querySelector('#simpanLamp').onchange = e => meta.set('simpan_lampiran', e.target.checked ? '1' : '0');
  isi.querySelector('#btnUnduhLamp').onclick = async e => {
    e.target.disabled = true; e.target.textContent = 'Mengunduh…';
    try {
      await meta.set('simpan_lampiran', '1');
      const n = await unduhSemuaLampiran();
      toast(`${n} lampiran diunduh.`, 'success');
    } catch (err) { toast(err.message, 'danger'); }
    halSinkron(isi);
  };
  const btnBackup = isi.querySelector('#btnBackup');
  if (btnBackup) btnBackup.onclick = async () => {
    btnBackup.disabled = true; btnBackup.textContent = 'Membuat backup di server…';
    try {
      const r = await panggil('backup', { timeout: 180000 });
      const lokasi = await simpanDanBagikanBackup(r.nama, r.data);
      await meta.set('backup_terakhir', r.nama);
      toast('Backup tersimpan' + (lokasi ? ' di ' + lokasi : '') + '.', 'success');
    } catch (err) { toast(err.message, 'danger'); }
    btnBackup.disabled = false; btnBackup.textContent = '⬇ Unduh backup penuh ke HP';
  };
  isi.querySelector('#frmServer').onsubmit = async e => {
    e.preventDefault();
    const url = rapikanUrl(e.target.url.value);
    if (!url) return toast('Alamat server tidak boleh kosong.', 'danger');
    await meta.set('server_url', url);
    toast('Alamat server disimpan.', 'success');
    sinkron();
  };
  isi.querySelector('#btnKeluar').onclick = async () => {
    const { tertunda: t } = await jumlahTertunda();
    const pesan = t
      ? `PERHATIAN: masih ada ${t} perubahan yang BELUM terkirim ke server dan akan HILANG.\n\nTetap keluar?`
      : 'Keluar dan hapus semua data dari HP ini? (Data di server tetap aman.)';
    if (!(await konfirmasi(pesan))) return;
    try { await panggil('logout', { method: 'POST', data: {}, timeout: 8000 }); } catch (e) { /* offline: abaikan */ }
    await kosongkanDb(['server_url']);
    location.hash = '#/login';
  };
}

// ------------------------------------------------------------------ cadangan file (semua mode)
function tombolCadangan() {
  return `<div class="d-flex flex-wrap gap-2 mb-1">
      <button id="btnEkspor" class="btn btn-outline-primary btn-sm">⬇ Ekspor cadangan</button>
      <label class="btn btn-outline-secondary btn-sm mb-0">⬆ Impor cadangan
        <input type="file" id="inpImpor" accept="application/json,.json" class="d-none"></label>
    </div>
    <p class="small text-muted">Cadangan berisi semua data & foto lampiran di HP ini. Simpan ke Google Drive / WhatsApp agar aman bila HP rusak atau aplikasi terhapus.</p>`;
}
function pasangCadangan(isi, segarkan) {
  isi.querySelector('#btnEkspor').onclick = async e => {
    const b = e.target; b.disabled = true; b.textContent = 'Menyiapkan…';
    try {
      const r = await eksporCadangan();
      toast(`Cadangan dibuat: ${r.jumlah} transaksi, ${r.lampiran} lampiran${r.lokasi ? ' (' + r.lokasi + ')' : ''}.`, 'success');
    } catch (err) { toast('Gagal ekspor: ' + err.message, 'danger'); }
    segarkan();
  };
  const inp = isi.querySelector('#inpImpor');
  inp.onchange = async () => {
    const f = inp.files[0]; inp.value = '';
    if (!f) return;
    if (!(await konfirmasi('Ganti SEMUA data di HP ini dengan isi file cadangan?\n\n' + f.name))) return;
    try {
      const r = await imporCadangan(await f.text());
      toast(`Cadangan dipulihkan: ${r.transaksi} transaksi, ${r.lampiran} lampiran.`, 'success');
      window.dispatchEvent(new CustomEvent('data-berubah'));
      if (await meta.get('token')) sinkron();
    } catch (err) { toast(err.message, 'danger'); }
    segarkan();
  };
}

// ------------------------------------------------------------------ mode tanpa server
async function halLokal(isi) {
  const me = await userSaya();
  const [cadangan, jml] = await Promise.all([
    meta.get('cadangan_terakhir'),
    db.get(`SELECT (SELECT COUNT(*) FROM proyek WHERE _hapus = 0) AS proyek,
      (SELECT COUNT(*) FROM transaksi WHERE _hapus = 0) AS trx,
      (SELECT COUNT(*) FROM lampiran WHERE _hapus = 0) AS lamp,
      (SELECT COUNT(*) FROM pemilik_modal WHERE _hapus = 0) AS pemilik`),
  ]);
  isi.innerHTML = `
    <div class="hal">
      <h1 class="h5 mb-3">Sinkronisasi</h1>
      <div class="alert alert-secondary py-2 small"><b>Mode tanpa server.</b> Semua data tersimpan di HP ini saja.
        Setelah server siap, tekan <b>Hubungkan ke server</b>; semua data akan dikirim otomatis.</div>
      <a href="#/login" class="btn btn-primary w-100 mb-3">Hubungkan ke server</a>
      <div class="kartu-info mb-3">
        <div><span>Pengguna</span><b>${esc(me.nama)}</b></div>
        <div><span>Data di HP</span><b>${jml.proyek} proyek · ${jml.trx} trx · ${jml.lamp} lampiran</b></div>
        <div><span>Pemilik modal</span><b>${jml.pemilik}</b></div>
        <div><span>Cadangan terakhir</span><b class="${!cadangan && jml.trx ? 'text-danger' : ''}">${cadangan ? relatif(cadangan) : 'belum pernah'}</b></div>
      </div>
      <h2 class="h6">Data</h2>
      <a href="#/pemilik" class="btn btn-outline-secondary btn-sm mb-2">Pemilik Modal</a>
      ${tombolCadangan()}
      <div class="alert alert-warning py-2 small mt-2">Selama belum terhubung ke server, buat <b>Ekspor cadangan</b> secara rutin (mis. tiap akhir hari) dan simpan di Google Drive.</div>
      <h2 class="h6 mt-4">Hapus data</h2>
      <button id="btnHapusSemua" class="btn btn-outline-danger btn-sm">Hapus semua data di HP</button>
    </div>`;
  pasangCadangan(isi, () => halLokal(isi));
  isi.querySelector('#btnHapusSemua').onclick = async () => {
    if (!(await konfirmasi('Hapus SEMUA data di HP ini? Data yang belum diekspor akan hilang permanen.'))) return;
    if (!(await konfirmasi('Yakin? Tindakan ini tidak bisa dibatalkan.'))) return;
    await kosongkanDb(['server_url']);
    location.hash = '#/login';
  };
}
