import { db } from './db.js';
import { userSaya, simpanProyek, hapusProyek } from './data.js';
import { esc, rupiah, toast, konfirmasi } from './util.js';

export async function halProyek(isi) {
  const me = await userSaya();
  const admin = me.role === 'admin';
  const rows = await db.all(`
    SELECT p.*, COUNT(t.uuid) AS jml,
      COALESCE(SUM(CASE WHEN t.jenis = 'penerimaan' THEN t.nilai ELSE -t.nilai END), 0) AS saldo
    FROM proyek p LEFT JOIN transaksi t ON t.proyek_uuid = p.uuid AND t._hapus = 0
    WHERE p._hapus = 0 GROUP BY p.uuid
    ORDER BY (p.owner_uuid = ?) DESC, p.nama COLLATE NOCASE`, [me.uuid]);

  isi.innerHTML = `
    <div class="hal">
      <h1 class="h5 mb-3">${admin ? 'Proyek' : 'Proyek Saya'}</h1>
      <form id="frmBaru" class="d-flex gap-2 mb-1">
        <input type="text" name="nama" class="form-control" maxlength="150" placeholder="Nama proyek baru" required>
        <button class="btn btn-primary text-nowrap">+ Buat</button>
      </form>
      <p class="small text-muted mb-3">${admin
        ? 'Hak akses user ke proyek diatur di versi web (Tools › Proyek › Akses).'
        : 'Proyek baru hanya terlihat oleh Anda dan admin. Untuk membagikan ke user lain, hubungi admin.'}</p>
      ${rows.length ? rows.map(p => {
        const milik = p.owner_uuid === me.uuid;
        const kelola = admin || milik;
        return `<div class="kartu-proyek statis" data-id="${p.uuid}">
          <div class="kiri">
            <div class="nama">${esc(p.nama)}
              ${milik ? '<span class="badge text-bg-success">Milik Anda</span>' : '<span class="badge text-bg-secondary">Dibagikan</span>'}
              ${p._dirty === 1 ? '<span class="tunda" title="Belum terkirim">●</span>' : ''}
            </div>
            <div class="kecil">${p.jml} transaksi · saldo ${rupiah(p.saldo)}</div>
            ${p._galat ? `<div class="kecil text-danger">⚠ ${esc(p._galat)}</div>` : ''}
          </div>
          <div class="d-flex flex-column gap-1">
            <a class="btn btn-sm btn-outline-primary" href="#/transaksi?proyek=${p.uuid}">Transaksi</a>
            ${kelola ? `<button class="btn btn-sm btn-outline-secondary" data-aksi="ubah">Ubah</button>
              ${p.jml ? '' : '<button class="btn btn-sm btn-outline-danger" data-aksi="hapus">Hapus</button>'}` : ''}
          </div>
        </div>`;
      }).join('') : '<div class="kosong">Belum ada proyek.</div>'}
    </div>`;

  isi.querySelector('#frmBaru').onsubmit = async e => {
    e.preventDefault();
    try {
      await simpanProyek({ nama: e.target.nama.value });
      toast('Proyek dibuat.', 'success');
      halProyek(isi);
    } catch (err) { toast(err.message, 'danger'); }
  };
  isi.querySelectorAll('[data-aksi]').forEach(b => b.onclick = async () => {
    const id = b.closest('[data-id]').dataset.id;
    const p = rows.find(r => r.uuid === id);
    try {
      if (b.dataset.aksi === 'ubah') {
        const nama = window.prompt('Nama proyek:', p.nama);
        if (nama === null || nama.trim() === p.nama) return;
        await simpanProyek({ uuid: id, nama });
      } else {
        if (!(await konfirmasi(`Hapus proyek "${p.nama}"?`))) return;
        await hapusProyek(id);
      }
      halProyek(isi);
    } catch (err) { toast(err.message, 'danger'); }
  });
}
