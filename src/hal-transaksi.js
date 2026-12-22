import { db } from './db.js';
import { daftarProyek, daftarPemilik } from './data.js';
import { COA, JENIS, esc, rupiah, tglIndo } from './util.js';

const PER = 50;
const KUNCI = ['proyek', 'pemilik', 'coa', 'jenis', 'dari', 'sampai', 'q'];

export async function halTransaksi(isi, param, masihAktif) {
  const f = Object.fromEntries(KUNCI.map(k => [k, param[k] || '']));
  const urut = param.urut === 'asc' ? 'ASC' : 'DESC';
  const [proyekList, pemilikList] = await Promise.all([daftarProyek(), daftarPemilik()]);
  const namaProyek = Object.fromEntries(proyekList.map(p => [p.uuid, p.nama]));
  const namaPemilik = Object.fromEntries(pemilikList.map(p => [p.uuid, p.nama]));

  const where = ['t._hapus = 0'], par = [];
  if (f.proyek) { where.push('t.proyek_uuid = ?'); par.push(f.proyek); }
  if (f.pemilik) { where.push('t.pemilik_uuid = ?'); par.push(f.pemilik); }
  if (COA[f.coa]) { where.push('t.coa = ?'); par.push(f.coa); }
  if (JENIS[f.jenis]) { where.push('t.jenis = ?'); par.push(f.jenis); }
  if (f.dari) { where.push('t.tanggal >= ?'); par.push(f.dari); }
  if (f.sampai) { where.push('t.tanggal <= ?'); par.push(f.sampai); }
  if (f.q) { where.push('(t.keterangan LIKE ? OR t.peserta LIKE ?)'); par.push(`%${f.q}%`, `%${f.q}%`); }
  const W = 'WHERE ' + where.join(' AND ');

  const agg = await db.get(`SELECT COUNT(*) AS n,
      COALESCE(SUM(CASE WHEN jenis = 'penerimaan' THEN nilai END), 0) AS masuk,
      COALESCE(SUM(CASE WHEN jenis = 'pengeluaran' THEN nilai END), 0) AS keluar
    FROM transaksi t ${W}`, par);

  const label = {
    proyek: 'Proyek: ' + (namaProyek[f.proyek] || '?'), pemilik: 'Pemilik: ' + (namaPemilik[f.pemilik] || '?'),
    coa: 'COA: ' + (COA[f.coa] || ''), jenis: JENIS[f.jenis] || '', dari: 'Dari ' + tglIndo(f.dari),
    sampai: 's/d ' + tglIndo(f.sampai), q: '“' + f.q + '”',
  };
  const aktif = KUNCI.filter(k => f[k]);
  const urlTanpa = k => '#/transaksi?' + new URLSearchParams(Object.fromEntries(KUNCI.filter(x => x !== k && f[x]).map(x => [x, f[x]]))).toString();
  const saldo = agg.masuk - agg.keluar;
  const opsi = (obj, pilih) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}" ${pilih === k ? 'selected' : ''}>${esc(v)}</option>`).join('');

  isi.innerHTML = `
    <div class="hal">
      <div class="d-flex justify-content-between align-items-start mb-2">
        <div>
          ${f.proyek ? '<a href="#/saldo" class="small text-muted text-decoration-none">‹ Saldo Proyek</a>' : ''}
          <h1 class="h5 mb-0">${f.proyek ? esc(namaProyek[f.proyek] || 'Proyek') : 'Transaksi'}</h1>
        </div>
        <a href="#/form${f.proyek ? '?proyek=' + f.proyek : ''}" class="btn btn-primary btn-sm">+ Baru</a>
      </div>

      <div class="kartu-filter mb-2">
        <div class="d-flex flex-wrap align-items-center gap-1">
          <button class="btn btn-sm btn-outline-primary" id="btnFilter" type="button">🔍 Filter${aktif.length ? ` <span class="badge bg-primary">${aktif.length}</span>` : ''}</button>
          ${aktif.map(k => `<a class="label-filter" href="${urlTanpa(k)}">${esc(label[k])} <b>×</b></a>`).join('')}
          <a class="ms-auto small text-decoration-none" href="#/transaksi?${new URLSearchParams({ ...Object.fromEntries(aktif.map(k => [k, f[k]])), urut: urut === 'DESC' ? 'asc' : 'desc' })}">Tanggal ${urut === 'DESC' ? '▼' : '▲'}</a>
        </div>
        <form id="panelFilter" class="mt-2 d-none">
          <div class="row g-2">
            <div class="col-12"><select name="proyek" class="form-select form-select-sm"><option value="">Semua proyek</option>${opsi(namaProyek, f.proyek)}</select></div>
            <div class="col-6"><select name="jenis" class="form-select form-select-sm"><option value="">Semua jenis</option>${opsi(JENIS, f.jenis)}</select></div>
            <div class="col-6"><select name="coa" class="form-select form-select-sm"><option value="">Semua COA</option>${opsi(COA, f.coa)}</select></div>
            <div class="col-12"><select name="pemilik" class="form-select form-select-sm"><option value="">Semua pemilik modal</option>${opsi(namaPemilik, f.pemilik)}</select></div>
            <div class="col-6"><label class="small text-muted">Dari</label><input type="date" name="dari" class="form-control form-control-sm" value="${esc(f.dari)}"></div>
            <div class="col-6"><label class="small text-muted">Sampai</label><input type="date" name="sampai" class="form-control form-control-sm" value="${esc(f.sampai)}"></div>
            <div class="col-12"><input type="search" name="q" class="form-control form-control-sm" placeholder="Cari keterangan / peserta" value="${esc(f.q)}"></div>
            <div class="col-12 d-flex gap-2"><button class="btn btn-primary btn-sm flex-fill">Terapkan</button><a href="#/transaksi" class="btn btn-outline-secondary btn-sm">Reset</a></div>
          </div>
        </form>
      </div>

      <div class="ringkas mb-2">
        ${agg.n} transaksi · <span class="text-success">${rupiah(agg.masuk)}</span> / <span class="text-danger">${rupiah(agg.keluar)}</span>
        · Saldo <b class="${saldo < 0 ? 'text-danger' : ''}">${rupiah(saldo)}</b>
      </div>
      <div id="daftar"></div>
      <div class="text-center my-3"><button id="lagi" class="btn btn-outline-secondary btn-sm d-none">Muat lagi</button></div>
    </div>`;

  isi.querySelector('#btnFilter').onclick = () => isi.querySelector('#panelFilter').classList.toggle('d-none');
  isi.querySelector('#panelFilter').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const q = Object.fromEntries([...fd.entries()].filter(([, v]) => String(v).trim() !== ''));
    if (urut === 'ASC') q.urut = 'asc';
    location.hash = '#/transaksi?' + new URLSearchParams(q);
  };

  const daftar = isi.querySelector('#daftar');
  const tombol = isi.querySelector('#lagi');
  let offset = 0;
  async function muat() {
    const rows = await db.all(`
      SELECT t.*, (SELECT COUNT(*) FROM lampiran l WHERE l.transaksi_uuid = t.uuid AND l._hapus = 0) AS n_lamp
      FROM transaksi t ${W}
      ORDER BY t.tanggal ${urut}, (t.jam IS NULL) ${urut === 'DESC' ? 'ASC' : 'DESC'}, t.jam ${urut}, t.diubah_at ${urut}
      LIMIT ${PER} OFFSET ${offset}`, par);
    if (!masihAktif()) return;
    if (!rows.length && !offset) {
      daftar.innerHTML = `<div class="kosong">${aktif.length ? 'Tidak ada transaksi yang cocok dengan filter.' : 'Belum ada transaksi.'}</div>`;
    }
    daftar.insertAdjacentHTML('beforeend', rows.map(t => `
      <a class="kartu-trx" href="#/form?id=${t.uuid}">
        <div class="baris1">
          <span class="tgl">${tglIndo(t.tanggal)}${t.jam ? ' ' + esc(t.jam) : ''}</span>
          <span class="nilai ${t.jenis === 'penerimaan' ? 'text-success' : 'text-danger'}">${t.jenis === 'penerimaan' ? '+' : '−'}${rupiah(t.nilai)}</span>
        </div>
        <div class="ket">${esc(t.keterangan)}</div>
        <div class="kecil">
          ${f.proyek ? '' : esc(namaProyek[t.proyek_uuid] || '') + ' · '}${COA[t.coa] || ''}${t.pemilik_uuid ? ' (' + esc(namaPemilik[t.pemilik_uuid] || '') + ')' : ''}
          ${t.peserta ? ' · ' + esc(t.peserta) : ''}
          ${t.n_lamp ? ` · 📎${t.n_lamp}` : ''}
          ${t._dirty === 1 ? '<span class="tunda" title="Belum terkirim ke server">● belum terkirim</span>' : ''}
          ${t._dirty === 2 ? `<span class="text-danger" title="${esc(t._galat)}">⚠ gagal sinkron</span>` : ''}
        </div>
      </a>`).join(''));
    offset += rows.length;
    tombol.classList.toggle('d-none', offset >= agg.n);
  }
  tombol.onclick = muat;
  await muat();
}
