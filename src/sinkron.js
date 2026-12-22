/**
 * Mesin sinkronisasi HP <-> server.
 *
 * - Semua input disimpan dulu di HP (_dirty=1), jadi aplikasi tetap jalan tanpa internet.
 * - PUSH: kirim perubahan HP ke server. Konflik: "perubahan terbaru menang" (diubah_at).
 * - PULL: ambil perubahan server sejak kursor terakhir (rev).
 * - Bila ID server berubah (server baru / dipulihkan dari backup / kena ransomware lalu dibangun ulang),
 *   HP melakukan REKONSILIASI: data yang hanya ada di HP dikirim ulang -> server ikut pulih.
 */
import { db, meta } from './db.js';
import { panggil } from './api.js';
import { simpanLampiran, bacaLampiran, hapusFileLampiran } from './berkas.js';
import { waktuUtc } from './util.js';

const KOLOM = {
  pemilik_modal: ['uuid', 'nama', 'rev', 'diubah_at'],
  proyek: ['uuid', 'nama', 'owner_uuid', 'rev', 'diubah_at'],
  transaksi: ['uuid', 'tanggal', 'jam', 'jenis', 'nilai', 'keterangan', 'peserta', 'proyek_uuid', 'coa', 'pemilik_uuid', 'rev', 'diubah_at'],
  lampiran: ['uuid', 'transaksi_uuid', 'nama_asli', 'mime', 'ukuran', 'rev', 'diubah_at'],
};
const DATA_PUSH = {
  pemilik_modal: ['nama'],
  proyek: ['nama', 'owner_uuid'],
  transaksi: ['tanggal', 'jam', 'jenis', 'nilai', 'keterangan', 'peserta', 'proyek_uuid', 'coa', 'pemilik_uuid'],
};
const TABEL = ['pemilik_modal', 'proyek', 'transaksi', 'lampiran'];

export const status = { berjalan: false, progres: '', galat: null, online: null, perluLogin: false, berubah: 0 };
let perubahanMasuk = 0;  // jumlah data dari server yang mengubah isi HP (untuk menyegarkan layar)
function kabari(ubah) {
  Object.assign(status, ubah);
  window.dispatchEvent(new CustomEvent('sinkron-status', { detail: { ...status } }));
}

// ------------------------------------------------------------------ hapus permanen di HP
export async function hapusLokalPermanen(tabel, uuid) {
  if (tabel === 'transaksi') {
    const l = await db.all('SELECT _file FROM lampiran WHERE transaksi_uuid = ?', [uuid]);
    for (const x of l) await hapusFileLampiran(x._file);
    await db.run('DELETE FROM lampiran WHERE transaksi_uuid = ?', [uuid]);
  }
  if (tabel === 'lampiran') {
    const l = await db.get('SELECT _file FROM lampiran WHERE uuid = ?', [uuid]);
    if (l) await hapusFileLampiran(l._file);
  }
  if (tabel === 'proyek') {
    const t = await db.all('SELECT uuid FROM transaksi WHERE proyek_uuid = ?', [uuid]);
    for (const x of t) await hapusLokalPermanen('transaksi', x.uuid);
  }
  await db.run(`DELETE FROM ${tabel} WHERE uuid = ?`, [uuid]);
}

// ------------------------------------------------------------------ terapkan data dari server
async function statusLokal(tabel, uuids) {
  const m = new Map();
  for (let i = 0; i < uuids.length; i += 400) {
    const bag = uuids.slice(i, i + 400);
    const rows = await db.all(`SELECT uuid, _dirty, diubah_at FROM ${tabel} WHERE uuid IN (${bag.map(() => '?').join(',')})`, bag);
    for (const r of rows) m.set(r.uuid, r);
  }
  return m;
}

async function terapkanBaris(tabel, rows) {
  if (!rows?.length) return;
  const kol = KOLOM[tabel];
  const kolUbah = kol.filter(k => k !== 'uuid');
  const lokal = await statusLokal(tabel, rows.map(r => r.uuid));
  const st = [];
  for (const r of rows) {
    const l = lokal.get(r.uuid);
    // Perubahan di HP yang lebih baru: biarkan, nanti dikirim ke server
    if (l && l._dirty && (l.diubah_at || '') > (r.diubah_at || '')) continue;
    if (l) {
      st.push([`UPDATE ${tabel} SET ${kolUbah.map(k => k + ' = ?').join(', ')}, _dirty = 0, _hapus = 0, _galat = NULL`
        + (tabel === 'lampiran' ? ', _unggah = 0' : '') + ' WHERE uuid = ?',
        [...kolUbah.map(k => r[k] ?? null), r.uuid]]);
    } else {
      st.push([`INSERT INTO ${tabel} (${kol.join(', ')}) VALUES (${kol.map(() => '?').join(', ')})`, kol.map(k => r[k] ?? null)]);
    }
  }
  perubahanMasuk += st.length;
  await db.batch(st);
}

async function terapkanHapus(list) {
  for (const h of list || []) {
    if (!TABEL.includes(h.tabel)) continue;
    const l = await db.get(`SELECT _dirty, diubah_at FROM ${h.tabel} WHERE uuid = ?`, [h.uuid]);
    if (!l) continue;
    if (l._dirty && (l.diubah_at || '') > (h.dihapus_at || '')) continue; // diubah di HP setelah dihapus di server
    if (h.tabel === 'proyek') {
      const n = await db.get('SELECT COUNT(*) AS n FROM transaksi WHERE proyek_uuid = ? AND _dirty > 0', [h.uuid]);
      if (n.n) { // jangan buang transaksi yang belum terkirim
        await db.run('UPDATE proyek SET _galat = ? WHERE uuid = ?', ['Proyek ini dihapus di server, tetapi masih ada transaksi di HP yang belum terkirim.', h.uuid]);
        continue;
      }
    }
    await hapusLokalPermanen(h.tabel, h.uuid);
    perubahanMasuk++;
  }
}

async function terapkanPaket(data, lihat) {
  for (const t of TABEL) {
    const rows = data[t] || [];
    if (lihat) rows.forEach(r => lihat[t].add(r.uuid));
    await terapkanBaris(t, rows);
  }
  await terapkanHapus(data.hapus);
}

// ------------------------------------------------------------------ PULL
async function pullKhusus(uuids, lihat) {
  for (let i = 0; i < uuids.length; i += 40) {
    const bag = uuids.slice(i, i + 40).join(',');
    let kursor = 0, res;
    do {
      res = await panggil('pull', { query: { since: kursor, limit: 500, proyek: bag }, timeout: 90000 });
      await terapkanPaket(res.data, lihat);
      kursor = res.kursor;
    } while (res.lebih);
  }
}

async function pull({ rekonsiliasi = false, lihat = null } = {}) {
  let kursor = rekonsiliasi ? 0 : Number(await meta.get('kursor', '0')) || 0;
  let res, putaran = 0;
  do {
    res = await panggil('pull', { query: { since: kursor, limit: 500 }, timeout: 90000 });
    await terapkanPaket(res.data, lihat);
    kursor = res.kursor;
    if (!rekonsiliasi) await meta.set('kursor', kursor);
    if (res.lebih) kabari({ progres: `Mengambil data… (${++putaran * 500}+)` });
  } while (res.lebih);
  await meta.set('user', JSON.stringify(res.user));

  const terlihat = new Set(res.proyek_terlihat);
  if (!rekonsiliasi) {
    // Akses proyek dicabut admin: hapus dari HP (kecuali masih ada transaksi yang belum terkirim)
    for (const p of await db.all('SELECT uuid, rev, _dirty FROM proyek')) {
      if (terlihat.has(p.uuid) || p.rev === 0 || p._dirty) continue;
      const n = await db.get('SELECT COUNT(*) AS n FROM transaksi WHERE proyek_uuid = ? AND _dirty > 0', [p.uuid]);
      if (n.n) {
        await db.run('UPDATE proyek SET _galat = ? WHERE uuid = ?', ['Akses ke proyek ini sudah dicabut; transaksi yang belum terkirim tidak bisa disinkronkan.', p.uuid]);
        continue;
      }
      await hapusLokalPermanen('proyek', p.uuid);
    }
  }
  // Proyek yang baru diberi akses: ambil seluruh isinya
  const lokal = new Set((await db.all('SELECT uuid FROM proyek')).map(r => r.uuid));
  const baru = [...terlihat].filter(u => !lokal.has(u));
  if (baru.length) {
    kabari({ progres: `Mengambil ${baru.length} proyek baru…` });
    await pullKhusus(baru, lihat);
  }
  return kursor;
}

// ------------------------------------------------------------------ PUSH
async function prosesHasil(tabel, rows, hasil) {
  const per = new Map(rows.map(r => [r.uuid, r]));
  for (const h of hasil || []) {
    const r = per.get(h.uuid);
    if (!r) continue;
    if (h.status === 'ok') {
      if (r._hapus) await hapusLokalPermanen(tabel, r.uuid);
      else await db.run(`UPDATE ${tabel} SET rev = ?, _dirty = 0, _galat = NULL WHERE uuid = ? AND diubah_at = ?`, [h.rev, r.uuid, r.diubah_at]);
    } else if (h.status === 'kalah') {
      // Server punya versi yang lebih baru: ikuti server
      if (h.hapus || !h.baris) await hapusLokalPermanen(tabel, r.uuid);
      else await terapkanBaris(tabel, [h.baris]);
    } else {
      await db.run(`UPDATE ${tabel} SET _dirty = 2, _galat = ? WHERE uuid = ? AND diubah_at = ?`, [h.alasan || 'Ditolak server', r.uuid, r.diubah_at]);
    }
  }
}

async function kirim(tabel, rows, hapus) {
  for (let i = 0; i < rows.length; i += 100) {
    const bag = rows.slice(i, i + 100);
    const perubahan = bag.map(r => ({
      tabel, uuid: r.uuid, hapus, diubah_at: r.diubah_at,
      ...(hapus ? {} : { data: Object.fromEntries(DATA_PUSH[tabel].map(k => [k, r[k] ?? null])) }),
    }));
    const res = await panggil('push', { method: 'POST', data: { perubahan }, timeout: 90000 });
    await prosesHasil(tabel, bag, res.hasil);
  }
}

async function unggahLampiran() {
  const rows = await db.all(`SELECT l.* FROM lampiran l JOIN transaksi t ON t.uuid = l.transaksi_uuid
                             WHERE l._dirty = 1 AND l._hapus = 0 AND l._unggah = 1 AND t._dirty = 0 ORDER BY l.diubah_at`);
  let i = 0;
  for (const l of rows) {
    kabari({ progres: `Mengirim lampiran ${++i}/${rows.length}…` });
    let data;
    try { data = await bacaLampiran(l._file); } catch (e) {
      await db.run('UPDATE lampiran SET _dirty = 2, _galat = ? WHERE uuid = ?', ['File lampiran tidak ditemukan di HP.', l.uuid]);
      continue;
    }
    const res = await panggil('unggah_lampiran', {
      method: 'POST', timeout: 120000,
      data: { uuid: l.uuid, transaksi_uuid: l.transaksi_uuid, nama_asli: l.nama_asli, mime: l.mime, diubah_at: l.diubah_at, data },
    });
    if (res.status === 'ok') await db.run('UPDATE lampiran SET rev = ?, _dirty = 0, _unggah = 0, _galat = NULL WHERE uuid = ?', [res.rev, l.uuid]);
    else await db.run('UPDATE lampiran SET _dirty = 2, _galat = ? WHERE uuid = ?', [res.alasan || 'Ditolak server', l.uuid]);
  }
}

async function push() {
  for (const t of ['pemilik_modal', 'proyek', 'transaksi']) {
    const rows = await db.all(`SELECT * FROM ${t} WHERE _dirty = 1 AND _hapus = 0 ORDER BY diubah_at`);
    if (rows.length) kabari({ progres: `Mengirim ${rows.length} perubahan…` });
    await kirim(t, rows, false);
  }
  await unggahLampiran();
  for (const t of ['lampiran', 'transaksi', 'proyek', 'pemilik_modal']) {
    const rows = await db.all(`SELECT * FROM ${t} WHERE _dirty = 1 AND _hapus = 1`);
    await kirim(t, rows, true);
  }
}

// ------------------------------------------------------------------ lampiran dari server -> HP
export async function unduhSatuLampiran(uuid) {
  const res = await panggil('lampiran', { query: { uuid }, timeout: 120000 });
  const path = await simpanLampiran(uuid, res.mime, res.data);
  await db.run('UPDATE lampiran SET _file = ? WHERE uuid = ?', [path, uuid]);
  return path;
}

async function unduhLampiran(maks = 40) {
  if ((await meta.get('simpan_lampiran', '1')) !== '1') return 0;
  const rows = await db.all('SELECT uuid FROM lampiran WHERE _file IS NULL AND _hapus = 0 AND rev > 0 LIMIT ?', [maks]);
  let i = 0;
  for (const r of rows) {
    kabari({ progres: `Mengunduh lampiran ${++i}/${rows.length}…` });
    try { await unduhSatuLampiran(r.uuid); } catch (e) {
      if (e.status === 404) await db.run("UPDATE lampiran SET _file = '-' WHERE uuid = ?", [r.uuid]); // tidak ada di server
      else throw e;
    }
  }
  return rows.length;
}

// ------------------------------------------------------------------ REKONSILIASI (server baru / dipulihkan)
async function rekonsiliasi(serverIdBaru) {
  kabari({ progres: 'Server baru/dipulihkan terdeteksi — mencocokkan data…' });
  await push();
  const lihat = Object.fromEntries(TABEL.map(t => [t, new Set()]));
  const kursor = await pull({ rekonsiliasi: true, lihat });

  // Data yang ada di HP tetapi tidak ada di server -> kirim ulang (memulihkan server)
  let jumlah = 0;
  for (const t of TABEL) {
    const rows = await db.all(`SELECT uuid${t === 'lampiran' ? ', _file' : ''} FROM ${t} WHERE _dirty = 0 AND _hapus = 0`);
    const st = [];
    for (const r of rows) {
      if (lihat[t].has(r.uuid)) continue;
      if (t === 'lampiran') {
        if (r._file && r._file !== '-') st.push(['UPDATE lampiran SET _dirty = 1, _unggah = 1, rev = 0 WHERE uuid = ?', [r.uuid]]);
        else { st.push(['DELETE FROM lampiran WHERE uuid = ?', [r.uuid]]); continue; }
      } else {
        st.push([`UPDATE ${t} SET _dirty = 1, rev = 0 WHERE uuid = ?`, [r.uuid]]);
      }
      jumlah++;
    }
    await db.batch(st);
  }
  if (jumlah) kabari({ progres: `Memulihkan ${jumlah} data ke server…` });
  await push();
  await meta.set('kursor', kursor);
  await meta.set('server_id', serverIdBaru);
  await meta.set('pulih_terakhir', JSON.stringify({ waktu: waktuUtc(), jumlah }));
  return jumlah;
}

// ------------------------------------------------------------------ API publik
let janji = null;
export function sinkron(opsi = {}) {
  if (!janji) janji = jalankan(opsi).finally(() => { janji = null; });
  return janji;
}

async function jalankan() {
  if (!(await meta.get('token'))) return { ok: false };
  perubahanMasuk = 0;
  kabari({ berjalan: true, galat: null, progres: 'Menghubungi server…', berubah: 0 });
  try {
    const info = await panggil('info', { timeout: 15000 });
    kabari({ online: true, perluLogin: false });
    await meta.set('user', JSON.stringify(info.user));
    const sidLokal = await meta.get('server_id');
    let pulih = null;
    if (sidLokal && sidLokal !== info.server_id) {
      pulih = await rekonsiliasi(info.server_id);
    } else {
      await push();
      kabari({ progres: 'Mengambil perubahan…' });
      await pull();
      if (!sidLokal) await meta.set('server_id', info.server_id);
    }
    await unduhLampiran();
    await meta.set('terakhir_sinkron', waktuUtc());
    kabari({ berjalan: false, progres: '', galat: null, berubah: perubahanMasuk });
    window.dispatchEvent(new CustomEvent('data-berubah'));
    return { ok: true, pulih };
  } catch (e) {
    kabari({ berjalan: false, progres: '', galat: e.message, online: e.jaringan ? false : status.online, perluLogin: e.kode === 'token', berubah: perubahanMasuk });
    window.dispatchEvent(new CustomEvent('data-berubah'));
    return { ok: false, galat: e };
  }
}

export async function unduhSemuaLampiran() {
  let total = 0, n;
  do { n = await unduhLampiran(40); total += n; } while (n === 40);
  kabari({ progres: '' });
  return total;
}

export async function jumlahTertunda() {
  let tertunda = 0, gagal = 0;
  for (const t of TABEL) {
    const r = await db.get(`SELECT SUM(_dirty = 1) AS a, SUM(_dirty = 2) AS b FROM ${t}`);
    tertunda += r?.a || 0; gagal += r?.b || 0;
  }
  return { tertunda, gagal };
}
