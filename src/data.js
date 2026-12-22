// Operasi data di HP (selalu ke database lokal; server menyusul saat sinkron)
import { db, meta } from './db.js';
import { uuid, waktuUtc, blobKeBase64, MAX_LAMPIRAN_MB } from './util.js';
import { simpanLampiran, hapusFileLampiran, perkecilFoto, MIME_OK } from './berkas.js';
import { hapusLokalPermanen } from './sinkron.js';

export async function userSaya() {
  return (await meta.json('user')) || { uuid: '', nama: '', role: 'user' };
}
export async function isAdmin() {
  return (await userSaya()).role === 'admin';
}

let pemicu = () => {};
/** Dipanggil main.js: jadwalkan sinkron otomatis setelah ada perubahan. */
export function setPemicuSinkron(fn) { pemicu = fn; }
function berubah() { pemicu(); window.dispatchEvent(new CustomEvent('data-berubah')); }

// ------------------------------------------------------------------ proyek
export async function daftarProyek() {
  return db.all('SELECT * FROM proyek WHERE _hapus = 0 ORDER BY nama COLLATE NOCASE');
}
export async function simpanProyek({ uuid: id, nama }) {
  nama = String(nama || '').trim();
  if (!nama) throw new Error('Nama proyek wajib diisi.');
  const kembar = await db.get('SELECT uuid FROM proyek WHERE nama = ? COLLATE NOCASE AND _hapus = 0 AND uuid != ?', [nama, id || '']);
  if (kembar) throw new Error('Nama proyek sudah dipakai.');
  const w = waktuUtc();
  if (id) {
    await db.run('UPDATE proyek SET nama = ?, diubah_at = ?, _dirty = 1, _galat = NULL WHERE uuid = ?', [nama, w, id]);
  } else {
    id = uuid();
    const me = await userSaya();
    await db.run('INSERT INTO proyek (uuid, nama, owner_uuid, diubah_at, _dirty) VALUES (?,?,?,?,1)', [id, nama, me.uuid, w]);
  }
  berubah();
  return id;
}
export async function hapusProyek(id) {
  const n = await db.get('SELECT COUNT(*) AS n FROM transaksi WHERE proyek_uuid = ? AND _hapus = 0', [id]);
  if (n.n) throw new Error('Proyek masih punya transaksi.');
  const p = await db.get('SELECT rev FROM proyek WHERE uuid = ?', [id]);
  if (!p) return;
  if (!p.rev) await hapusLokalPermanen('proyek', id);
  else await db.run('UPDATE proyek SET _hapus = 1, _dirty = 1, _galat = NULL, diubah_at = ? WHERE uuid = ?', [waktuUtc(), id]);
  berubah();
}
export async function bolehKelolaProyek(p) {
  const me = await userSaya();
  return me.role === 'admin' || p.owner_uuid === me.uuid;
}

// ------------------------------------------------------------------ pemilik modal
export async function daftarPemilik() {
  return db.all('SELECT * FROM pemilik_modal WHERE _hapus = 0 ORDER BY nama COLLATE NOCASE');
}
export async function simpanPemilik({ uuid: id, nama }) {
  nama = String(nama || '').trim();
  if (!nama) throw new Error('Nama pemilik modal wajib diisi.');
  const kembar = await db.get('SELECT uuid FROM pemilik_modal WHERE nama = ? COLLATE NOCASE AND _hapus = 0 AND uuid != ?', [nama, id || '']);
  if (kembar) throw new Error('Nama pemilik modal sudah ada.');
  const w = waktuUtc();
  if (id) await db.run('UPDATE pemilik_modal SET nama = ?, diubah_at = ?, _dirty = 1, _galat = NULL WHERE uuid = ?', [nama, w, id]);
  else { id = uuid(); await db.run('INSERT INTO pemilik_modal (uuid, nama, diubah_at, _dirty) VALUES (?,?,?,1)', [id, nama, w]); }
  berubah();
  return id;
}
export async function hapusPemilik(id) {
  const n = await db.get('SELECT COUNT(*) AS n FROM transaksi WHERE pemilik_uuid = ? AND _hapus = 0', [id]);
  if (n.n) throw new Error('Masih dipakai di transaksi.');
  const p = await db.get('SELECT rev FROM pemilik_modal WHERE uuid = ?', [id]);
  if (!p) return;
  if (!p.rev) await hapusLokalPermanen('pemilik_modal', id);
  else await db.run('UPDATE pemilik_modal SET _hapus = 1, _dirty = 1, _galat = NULL, diubah_at = ? WHERE uuid = ?', [waktuUtc(), id]);
  berubah();
}

// ------------------------------------------------------------------ transaksi
export async function ambilTransaksi(id) {
  return db.get('SELECT * FROM transaksi WHERE uuid = ? AND _hapus = 0', [id]);
}

export async function simpanTransaksi(d) {
  const w = waktuUtc();
  const vals = [d.tanggal, d.jam || null, d.jenis, d.nilai, d.keterangan, d.peserta || null, d.proyek_uuid, d.coa,
                d.coa === 'pinjaman_modal' ? d.pemilik_uuid : null, w];
  let id = d.uuid;
  if (id) {
    await db.run(`UPDATE transaksi SET tanggal=?, jam=?, jenis=?, nilai=?, keterangan=?, peserta=?, proyek_uuid=?, coa=?,
                  pemilik_uuid=?, diubah_at=?, _dirty=1, _galat=NULL WHERE uuid=?`, [...vals, id]);
  } else {
    id = uuid();
    await db.run(`INSERT INTO transaksi (tanggal, jam, jenis, nilai, keterangan, peserta, proyek_uuid, coa, pemilik_uuid, diubah_at, uuid, _dirty)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`, [...vals, id]);
  }
  berubah();
  return id;
}

export async function hapusTransaksi(id) {
  const t = await db.get('SELECT rev FROM transaksi WHERE uuid = ?', [id]);
  if (!t) return;
  if (!t.rev) {
    await hapusLokalPermanen('transaksi', id);
  } else {
    // Lampiran ikut terhapus di server (cascade); di HP langsung dibuang
    for (const l of await db.all('SELECT _file FROM lampiran WHERE transaksi_uuid = ?', [id])) await hapusFileLampiran(l._file);
    await db.run('DELETE FROM lampiran WHERE transaksi_uuid = ?', [id]);
    await db.run('UPDATE transaksi SET _hapus = 1, _dirty = 1, _galat = NULL, diubah_at = ? WHERE uuid = ?', [waktuUtc(), id]);
  }
  berubah();
}

// ------------------------------------------------------------------ lampiran
export async function daftarLampiran(trxId) {
  return db.all('SELECT * FROM lampiran WHERE transaksi_uuid = ? AND _hapus = 0 ORDER BY diubah_at', [trxId]);
}

/** Siapkan file (foto diperkecil) sebelum disimpan. */
export async function siapkanFile(file) {
  const nama = file.name || 'lampiran';
  const p = await perkecilFoto(file, nama);
  if (!MIME_OK.includes(p.mime)) throw new Error(`${nama}: jenis file tidak didukung (foto JPG/PNG/WEBP/GIF atau PDF).`);
  if (p.blob.size > MAX_LAMPIRAN_MB * 1048576) throw new Error(`${nama}: lebih dari ${MAX_LAMPIRAN_MB} MB.`);
  return { blob: p.blob, mime: p.mime, nama: p.nama, ukuran: p.blob.size };
}

export async function tambahLampiran(trxId, siap) {
  const id = uuid();
  const path = await simpanLampiran(id, siap.mime, await blobKeBase64(siap.blob));
  await db.run(`INSERT INTO lampiran (uuid, transaksi_uuid, nama_asli, mime, ukuran, diubah_at, _dirty, _unggah, _file)
                VALUES (?,?,?,?,?,?,1,1,?)`, [id, trxId, siap.nama, siap.mime, siap.ukuran, waktuUtc(), path]);
  return id;
}

export async function hapusLampiran(id) {
  const l = await db.get('SELECT rev, _file FROM lampiran WHERE uuid = ?', [id]);
  if (!l) return;
  if (!l.rev) await hapusLokalPermanen('lampiran', id);
  else {
    await hapusFileLampiran(l._file);
    await db.run("UPDATE lampiran SET _hapus = 1, _dirty = 1, _file = NULL, diubah_at = ? WHERE uuid = ?", [waktuUtc(), id]);
  }
}

export function selesaiUbahLampiran() { berubah(); }

// ------------------------------------------------------------------ data gagal sinkron
export async function daftarGagal() {
  const hasil = [];
  const label = {
    pemilik_modal: r => 'Pemilik modal: ' + r.nama,
    proyek: r => 'Proyek: ' + r.nama,
    transaksi: r => `Transaksi ${r.tanggal}: ${r.keterangan}`,
    lampiran: r => 'Lampiran: ' + r.nama_asli,
  };
  for (const t of Object.keys(label)) {
    for (const r of await db.all(`SELECT * FROM ${t} WHERE _dirty = 2 OR (_galat IS NOT NULL AND _galat != '')`)) {
      hasil.push({ tabel: t, uuid: r.uuid, judul: label[t](r), alasan: r._galat, rev: r.rev });
    }
  }
  return hasil;
}
export async function cobaLagi(tabel, id) {
  await db.run(`UPDATE ${tabel} SET _dirty = 1, _galat = NULL WHERE uuid = ? AND _dirty = 2`, [id]);
  await db.run(`UPDATE ${tabel} SET _galat = NULL WHERE uuid = ?`, [id]);
  berubah();
}
/** Buang versi HP; versi server diambil ulang pada sinkron berikutnya. */
export async function buangPerubahan(tabel, id) {
  const r = await db.get(`SELECT rev FROM ${tabel} WHERE uuid = ?`, [id]);
  await hapusLokalPermanen(tabel, id);
  if (r?.rev) await meta.set('kursor', '0');
  berubah();
}
