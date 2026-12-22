// Ekspor / impor seluruh data HP ke satu file (cadangan di luar aplikasi, mis. Google Drive / WhatsApp)
import { db, meta } from './db.js';
import { bacaLampiran, simpanLampiran, simpanDanBagikanFile } from './berkas.js';
import { waktuUtc } from './util.js';

const TABEL = ['pemilik_modal', 'proyek', 'transaksi', 'lampiran'];

export async function eksporCadangan({ denganLampiran = true } = {}) {
  const data = { aplikasi: 'Profin', versi: 1, dibuat: waktuUtc(), tabel: {}, file: {}, meta: {} };
  for (const t of TABEL) data.tabel[t] = await db.all(`SELECT * FROM ${t}`);
  for (const k of ['mode', 'user', 'username', 'server_url']) data.meta[k] = await meta.get(k);
  let lewat = 0;
  if (denganLampiran) {
    for (const l of data.tabel.lampiran) {
      if (!l._file || l._file === '-') continue;
      try { data.file[l.uuid] = await bacaLampiran(l._file); } catch (e) { lewat++; }
    }
  }
  const d = new Date();
  const p2 = n => String(n).padStart(2, '0');
  const nama = `profin-cadangan-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.json`;
  const json = JSON.stringify(data);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  const lokasi = await simpanDanBagikanFile(nama, b64, 'application/json', 'Cadangan Profin');
  await meta.set('cadangan_terakhir', waktuUtc());
  return {
    nama, lokasi, lewat,
    jumlah: data.tabel.transaksi.filter(t => !t._hapus).length,
    lampiran: Object.keys(data.file).length,
  };
}

/** Pulihkan dari file cadangan. Data HP saat ini diganti seluruhnya. */
export async function imporCadangan(teks) {
  let data;
  try { data = JSON.parse(teks); } catch (e) { throw new Error('File bukan cadangan Profin (format tidak dikenali).'); }
  if (data?.aplikasi !== 'Profin' || !data.tabel) throw new Error('File bukan cadangan Profin.');

  const st = TABEL.slice().reverse().map(t => [`DELETE FROM ${t}`]);
  for (const t of TABEL) {
    for (const r of data.tabel[t] || []) {
      const row = { ...r };
      if (t === 'lampiran') row._file = null;
      const kol = Object.keys(row);
      st.push([`INSERT INTO ${t} (${kol.join(', ')}) VALUES (${kol.map(() => '?').join(', ')})`, kol.map(k => row[k])]);
    }
  }
  await db.batch(st);

  let n = 0;
  for (const l of data.tabel.lampiran || []) {
    const isi = data.file?.[l.uuid];
    if (!isi) continue;
    const path = await simpanLampiran(l.uuid, l.mime, isi);
    await db.run('UPDATE lampiran SET _file = ? WHERE uuid = ?', [path, l.uuid]);
    n++;
  }
  // Akun & mode ikut dipulihkan hanya bila HP belum terhubung ke server
  if (!(await meta.get('token'))) {
    for (const [k, v] of Object.entries(data.meta || {})) if (v !== null && v !== undefined) await meta.set(k, v);
  }
  // Sinkron berikutnya mencocokkan ulang semuanya dengan server
  await meta.set('kursor', '0');
  return { transaksi: (data.tabel.transaksi || []).filter(t => !t._hapus).length, lampiran: n };
}
