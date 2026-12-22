import { db, meta } from './db.js';
import { isAdmin, simpanPemilik, hapusPemilik } from './data.js';
import { esc, rupiah, toast, konfirmasi } from './util.js';

export async function halPemilik(isi) {
  const bolehKelola = (await isAdmin()) || (await meta.get('mode')) === 'lokal';
  const rows = await db.all(`
    SELECT m.*, COUNT(t.uuid) AS jml,
      COALESCE(SUM(CASE WHEN t.jenis = 'penerimaan' THEN t.nilai ELSE -t.nilai END), 0) AS saldo
    FROM pemilik_modal m LEFT JOIN transaksi t ON t.pemilik_uuid = m.uuid AND t._hapus = 0
    WHERE m._hapus = 0 GROUP BY m.uuid ORDER BY m.nama COLLATE NOCASE`);

  isi.innerHTML = `
    <div class="hal">
      <a href="javascript:history.back()" class="small text-muted text-decoration-none">‹ Kembali</a>
      <h1 class="h5 mb-3">Pemilik Modal</h1>
      ${bolehKelola ? `<form id="frmBaru" class="d-flex gap-2 mb-3">
        <input type="text" name="nama" class="form-control" maxlength="150" placeholder="Nama pemilik modal" required>
        <button class="btn btn-primary text-nowrap">+ Tambah</button>
      </form>` : '<p class="small text-muted">Pemilik modal dikelola admin.</p>'}
      ${rows.length ? rows.map(m => `
        <div class="kartu-proyek statis" data-id="${m.uuid}">
          <div class="kiri">
            <div class="nama">${esc(m.nama)} ${m._dirty === 1 ? '<span class="tunda" title="Belum terkirim">●</span>' : ''}</div>
            <div class="kecil">${m.jml} transaksi · saldo pinjaman ${rupiah(m.saldo)}</div>
            ${m._galat ? `<div class="kecil text-danger">⚠ ${esc(m._galat)}</div>` : ''}
          </div>
          ${bolehKelola ? `<div class="d-flex flex-column gap-1">
            <button class="btn btn-sm btn-outline-secondary" data-aksi="ubah">Ubah</button>
            ${m.jml ? '' : '<button class="btn btn-sm btn-outline-danger" data-aksi="hapus">Hapus</button>'}
          </div>` : ''}
        </div>`).join('') : '<div class="kosong">Belum ada pemilik modal.</div>'}
      <p class="small text-muted mt-3">Saldo pinjaman = dana masuk dari pemilik modal dikurangi pengembalian (COA Pinjaman Modal).</p>
    </div>`;

  const frm = isi.querySelector('#frmBaru');
  if (frm) frm.onsubmit = async e => {
    e.preventDefault();
    try { await simpanPemilik({ nama: e.target.nama.value }); toast('Pemilik modal ditambahkan.', 'success'); halPemilik(isi); }
    catch (err) { toast(err.message, 'danger'); }
  };
  isi.querySelectorAll('[data-aksi]').forEach(b => b.onclick = async () => {
    const id = b.closest('[data-id]').dataset.id;
    const m = rows.find(r => r.uuid === id);
    try {
      if (b.dataset.aksi === 'ubah') {
        const nama = window.prompt('Nama pemilik modal:', m.nama);
        if (nama === null || nama.trim() === m.nama) return;
        await simpanPemilik({ uuid: id, nama });
      } else {
        if (!(await konfirmasi(`Hapus pemilik modal "${m.nama}"?`))) return;
        await hapusPemilik(id);
      }
      halPemilik(isi);
    } catch (err) { toast(err.message, 'danger'); }
  });
}
