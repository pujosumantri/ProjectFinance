import { db, meta } from './db.js';
import { userSaya } from './data.js';
import { esc, rupiah, tglIndo, relatif } from './util.js';

export async function halSaldo(isi) {
  const me = await userSaya();
  const proyek = await db.all(`
    SELECT p.uuid, p.nama, p.owner_uuid, p._dirty, p._galat,
           COUNT(t.uuid) AS jml, MAX(t.tanggal) AS terakhir,
           COALESCE(SUM(CASE WHEN t.jenis = 'penerimaan'  THEN t.nilai END), 0) AS masuk,
           COALESCE(SUM(CASE WHEN t.jenis = 'pengeluaran' THEN t.nilai END), 0) AS keluar
    FROM proyek p LEFT JOIN transaksi t ON t.proyek_uuid = p.uuid AND t._hapus = 0
    WHERE p._hapus = 0
    GROUP BY p.uuid, p.nama, p.owner_uuid, p._dirty, p._galat
    ORDER BY (COUNT(t.uuid) = 0), MAX(t.tanggal) DESC, p.nama COLLATE NOCASE`);
  const tot = proyek.reduce((a, p) => ({ masuk: a.masuk + p.masuk, keluar: a.keluar + p.keluar, jml: a.jml + p.jml }), { masuk: 0, keluar: 0, jml: 0 });
  const saldo = tot.masuk - tot.keluar;

  const lokal = (await meta.get('mode')) === 'lokal';
  const cadangan = lokal ? await meta.get('cadangan_terakhir') : null;
  const lamaCadangan = !cadangan || (Date.now() - new Date(cadangan.replace(' ', 'T') + 'Z').getTime()) > 86400000;
  isi.innerHTML = `
    <div class="hal">
      ${lokal && tot.jml ? `<a href="#/sinkron" class="d-block alert ${lamaCadangan ? 'alert-warning' : 'alert-secondary'} py-2 small text-decoration-none mb-3">
        Mode tanpa server · cadangan terakhir: <b>${cadangan ? relatif(cadangan) : 'belum pernah'}</b>${lamaCadangan ? ' — ketuk untuk ekspor cadangan' : ''}</a>` : ''}
      <div class="d-flex justify-content-between align-items-center mb-3">
        <h1 class="h5 mb-0">Saldo Proyek</h1>
        <small class="text-muted">${me.nama ? esc(me.nama) : ''}</small>
      </div>
      <div class="kartu-total mb-3">
        <div><small>Penerimaan</small><b class="text-success">${rupiah(tot.masuk)}</b></div>
        <div><small>Pengeluaran</small><b class="text-danger">${rupiah(tot.keluar)}</b></div>
        <div class="besar"><small>Saldo · ${tot.jml} transaksi</small><b class="${saldo < 0 ? 'text-danger' : 'text-primary'}">${rupiah(saldo)}</b></div>
      </div>
      ${proyek.length > 6 ? '<input type="search" id="cari" class="form-control mb-2" placeholder="Cari proyek…">' : ''}
      <div id="daftar">
        ${proyek.length ? proyek.map(p => {
          const s = p.masuk - p.keluar;
          return `<a class="kartu-proyek" href="#/transaksi?proyek=${p.uuid}" data-nama="${esc(p.nama.toLowerCase())}">
            <div class="kiri">
              <div class="nama">${esc(p.nama)}
                ${me.role !== 'admin' && p.owner_uuid !== me.uuid ? '<span class="badge text-bg-secondary">Dibagikan</span>' : ''}
                ${p._dirty === 1 ? '<span class="tunda" title="Belum terkirim">●</span>' : ''}
                ${p._galat ? '<span class="text-danger" title="' + esc(p._galat) + '">⚠</span>' : ''}
              </div>
              <div class="kecil">${p.jml} trx${p.terakhir ? ' · ' + tglIndo(p.terakhir, true) : ''}</div>
              <div class="kecil"><span class="text-success">${rupiah(p.masuk)}</span> / <span class="text-danger">${rupiah(p.keluar)}</span></div>
            </div>
            <div class="saldo ${s < 0 ? 'text-danger' : ''}">${rupiah(s)}</div>
          </a>`;
        }).join('') : `<div class="kosong">Belum ada proyek.<br><a href="#/proyek">Buat proyek baru</a></div>`}
      </div>
    </div>`;

  const cari = isi.querySelector('#cari');
  if (cari) cari.addEventListener('input', () => {
    const q = cari.value.trim().toLowerCase();
    isi.querySelectorAll('.kartu-proyek').forEach(a => { a.style.display = a.dataset.nama.includes(q) ? '' : 'none'; });
  });
}
