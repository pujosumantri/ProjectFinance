import { Capacitor } from '@capacitor/core';
import {
  ambilTransaksi, daftarProyek, daftarPemilik, simpanTransaksi, hapusTransaksi,
  daftarLampiran, siapkanFile, tambahLampiran, hapusLampiran, selesaiUbahLampiran,
} from './data.js';
import { ambilFotoKamera, dataUrlLampiran, bukaDiLuar } from './berkas.js';
import { unduhSatuLampiran } from './sinkron.js';
import { COA, JENIS, esc, hariIni, jamSekarang, parseNilai, formatNilaiInput, nilaiKeInput, ukuranFile, toast, konfirmasi } from './util.js';

export async function halForm(isi, param) {
  const ubah = param.id ? await ambilTransaksi(param.id) : null;
  if (param.id && !ubah) {
    isi.innerHTML = '<div class="hal"><div class="alert alert-warning">Transaksi tidak ditemukan (mungkin sudah dihapus).</div><a href="#/transaksi">‹ Kembali</a></div>';
    return;
  }
  const [proyekList, pemilikList] = await Promise.all([daftarProyek(), daftarPemilik()]);
  const d = ubah || {
    tanggal: hariIni(), jam: jamSekarang(), jenis: 'pengeluaran', nilai: '', keterangan: '', peserta: '',
    proyek_uuid: param.proyek || '', coa: 'kas', pemilik_uuid: '',
  };
  const lampiranAda = ubah ? await daftarLampiran(ubah.uuid) : [];
  const antrian = [];          // file baru: { blob, mime, nama, ukuran, url }
  const akanDihapus = new Set();

  isi.innerHTML = `
    <div class="hal">
      <a href="javascript:history.back()" class="small text-muted text-decoration-none">‹ Kembali</a>
      <h1 class="h5 mb-3">${ubah ? 'Ubah Transaksi' : 'Transaksi Baru'}</h1>
      ${ubah?._galat ? `<div class="alert alert-danger py-2 small">Gagal sinkron: ${esc(ubah._galat)}<br>Perbaiki lalu simpan lagi.</div>` : ''}
      ${!proyekList.length ? '<div class="alert alert-warning py-2 small">Belum ada proyek. <a href="#/proyek">Buat proyek dulu</a>.</div>' : ''}
      <form id="frm" autocomplete="off" novalidate>
        <div class="row g-2">
          <div class="col-7"><label class="form-label">Tanggal</label><input type="date" name="tanggal" class="form-control" required value="${esc(d.tanggal)}"></div>
          <div class="col-5"><label class="form-label">Jam</label><input type="time" name="jam" class="form-control" value="${esc(d.jam || '')}"></div>
          <div class="col-12">
            <div class="btn-group w-100" role="group">
              ${Object.entries(JENIS).map(([k, v]) => `
                <input type="radio" class="btn-check" name="jenis" id="j_${k}" value="${k}" ${d.jenis === k ? 'checked' : ''}>
                <label class="btn btn-outline-${k === 'penerimaan' ? 'success' : 'danger'}" for="j_${k}">${v}</label>`).join('')}
            </div>
          </div>
          <div class="col-12"><label class="form-label">Nilai (Rp)</label>
            <input type="text" name="nilai" id="nilai" class="form-control form-control-lg text-end" inputmode="decimal" placeholder="0" value="${d.nilai !== '' ? nilaiKeInput(d.nilai) : ''}"></div>
          <div class="col-12"><label class="form-label">Proyek</label>
            <select name="proyek_uuid" class="form-select" required>
              <option value="">-- Pilih proyek --</option>
              ${proyekList.map(p => `<option value="${p.uuid}" ${d.proyek_uuid === p.uuid ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}
            </select></div>
          <div class="col-12"><label class="form-label">Keterangan</label><input type="text" name="keterangan" class="form-control" maxlength="255" value="${esc(d.keterangan)}"></div>
          <div class="col-12"><label class="form-label">Peserta</label><input type="text" name="peserta" class="form-control" maxlength="255" placeholder="Pisahkan dengan koma" value="${esc(d.peserta || '')}"></div>
          <div class="col-6"><label class="form-label">COA</label>
            <select name="coa" id="coa" class="form-select">${Object.entries(COA).map(([k, v]) => `<option value="${k}" ${d.coa === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <div class="col-6" id="grpPemilik"><label class="form-label d-flex justify-content-between">Pemilik Modal <a href="#/pemilik" class="small">kelola</a></label>
            <select name="pemilik_uuid" class="form-select"><option value="">-- Pilih --</option>
              ${pemilikList.map(p => `<option value="${p.uuid}" ${d.pemilik_uuid === p.uuid ? 'selected' : ''}>${esc(p.nama)}</option>`).join('')}
            </select></div>

          <div class="col-12">
            <label class="form-label">Lampiran <small class="text-muted">(foto nota / PDF)</small></label>
            <div id="lampAda" class="grid-lamp"></div>
            <div class="d-flex gap-2 my-2">
              <button type="button" id="btnKamera" class="btn btn-outline-primary flex-fill">📷 Ambil Foto</button>
              <label class="btn btn-outline-secondary flex-fill mb-0">📁 Pilih File
                <input type="file" id="inpFile" accept="image/*,application/pdf" multiple class="d-none"></label>
              <input type="file" id="inpKamera" accept="image/*" capture="environment" class="d-none">
            </div>
            <div id="lampBaru" class="grid-lamp"></div>
          </div>
        </div>
        <div class="d-flex gap-2 mt-4 mb-2">
          <button class="btn btn-primary flex-fill" id="btnSimpan">Simpan</button>
          ${ubah ? '<button type="button" id="btnHapus" class="btn btn-outline-danger">Hapus</button>' : ''}
        </div>
        <p class="small text-muted">Data disimpan di HP dulu, lalu otomatis dikirim ke server saat ada internet.</p>
      </form>
    </div>`;

  const frm = isi.querySelector('#frm');
  const coa = isi.querySelector('#coa');
  const grp = isi.querySelector('#grpPemilik');
  const togglePemilik = () => { grp.style.display = coa.value === 'pinjaman_modal' ? '' : 'none'; };
  coa.onchange = togglePemilik;
  togglePemilik();
  const nilai = isi.querySelector('#nilai');
  nilai.addEventListener('input', () => { nilai.value = formatNilaiInput(nilai.value); });

  // ---------------------------------------------------------------- lampiran yang sudah ada
  const wadahAda = isi.querySelector('#lampAda');
  async function gambarAda() {
    wadahAda.innerHTML = '';
    for (const l of lampiranAda) {
      const kotak = document.createElement('div');
      kotak.className = 'kotak-lamp' + (akanDihapus.has(l.uuid) ? ' dihapus' : '');
      let pratinjau = '<div class="thumb-ikon">PDF</div>';
      if (l._file && l._file !== '-' && l.mime?.startsWith('image/')) {
        try { pratinjau = `<img src="${await dataUrlLampiran(l._file, l.mime)}" alt="">`; } catch (e) { pratinjau = '<div class="thumb-ikon">?</div>'; }
      } else if (!l._file) {
        pratinjau = '<div class="thumb-ikon">☁<small>ketuk untuk unduh</small></div>';
      }
      kotak.innerHTML = `${pratinjau}<div class="nama">${esc(l.nama_asli)}</div>
        <button type="button" class="btn btn-link btn-sm p-0 text-danger">${akanDihapus.has(l.uuid) ? 'Batal hapus' : 'Hapus'}</button>`;
      kotak.querySelector('button').onclick = () => { akanDihapus.has(l.uuid) ? akanDihapus.delete(l.uuid) : akanDihapus.add(l.uuid); gambarAda(); };
      kotak.firstElementChild.onclick = async () => {
        try {
          if (!l._file) {
            toast('Mengunduh lampiran…');
            l._file = await unduhSatuLampiran(l.uuid);
            gambarAda();
          }
          if (l._file === '-') return toast('File lampiran tidak ada di server.', 'warning');
          if (l.mime?.startsWith('image/')) tampilkanGambar(await dataUrlLampiran(l._file, l.mime));
          else await bukaDiLuar(l._file, l.mime, l.nama_asli);
        } catch (e) { toast(e.message, 'danger'); }
      };
      wadahAda.append(kotak);
    }
  }
  gambarAda();

  // ---------------------------------------------------------------- lampiran baru
  const wadahBaru = isi.querySelector('#lampBaru');
  function gambarBaru() {
    wadahBaru.innerHTML = '';
    antrian.forEach((f, i) => {
      const k = document.createElement('div');
      k.className = 'kotak-lamp baru';
      k.innerHTML = `${f.mime.startsWith('image/') ? `<img src="${f.url}" alt="">` : '<div class="thumb-ikon">PDF</div>'}
        <div class="nama">${esc(f.nama)}</div><div class="small text-muted">${ukuranFile(f.ukuran)}</div>
        <button type="button" class="btn btn-link btn-sm p-0 text-danger">Batal</button>`;
      k.querySelector('button').onclick = () => { URL.revokeObjectURL(f.url); antrian.splice(i, 1); gambarBaru(); };
      wadahBaru.append(k);
    });
  }
  async function tambahkan(files) {
    for (const file of files) {
      try {
        const s = await siapkanFile(file);
        antrian.push({ ...s, url: URL.createObjectURL(s.blob) });
      } catch (e) { toast(e.message, 'danger'); }
    }
    gambarBaru();
  }
  const inpFile = isi.querySelector('#inpFile');
  const inpKamera = isi.querySelector('#inpKamera');
  inpFile.onchange = () => { tambahkan([...inpFile.files]); inpFile.value = ''; };
  inpKamera.onchange = () => { tambahkan([...inpKamera.files]); inpKamera.value = ''; };
  isi.querySelector('#btnKamera').onclick = async () => {
    if (!Capacitor.isNativePlatform()) return inpKamera.click();
    try {
      const f = await ambilFotoKamera();
      if (f) tambahkan([f]);
    } catch (e) {
      if (!/cancel/i.test(e.message || '')) { toast('Kamera: ' + e.message, 'warning'); inpKamera.click(); }
    }
  };

  // ---------------------------------------------------------------- simpan & hapus
  frm.onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(frm).entries());
    const n = parseNilai(fd.nilai);
    const galat = [];
    if (!fd.tanggal) galat.push('Tanggal wajib diisi.');
    if (!(n > 0)) galat.push('Nilai harus lebih dari 0.');
    if (!fd.proyek_uuid) galat.push('Proyek harus dipilih.');
    if (!String(fd.keterangan).trim()) galat.push('Keterangan wajib diisi.');
    if (fd.coa === 'pinjaman_modal' && !fd.pemilik_uuid) galat.push('Pemilik modal harus dipilih untuk Pinjaman Modal.');
    if (galat.length) return toast(galat.join(' '), 'danger');

    const btn = isi.querySelector('#btnSimpan');
    btn.disabled = true; btn.textContent = 'Menyimpan…';
    try {
      const id = await simpanTransaksi({
        uuid: ubah?.uuid, tanggal: fd.tanggal, jam: fd.jam, jenis: fd.jenis, nilai: n,
        keterangan: String(fd.keterangan).trim(), peserta: String(fd.peserta || '').trim(),
        proyek_uuid: fd.proyek_uuid, coa: fd.coa, pemilik_uuid: fd.pemilik_uuid || null,
      });
      for (const u of akanDihapus) await hapusLampiran(u);
      for (const f of antrian) await tambahLampiran(id, f);
      if (antrian.length || akanDihapus.size) selesaiUbahLampiran();
      toast(ubah ? 'Transaksi diperbarui.' : 'Transaksi disimpan.', 'success');
      location.replace('#/transaksi?proyek=' + fd.proyek_uuid);
    } catch (err) {
      toast('Gagal menyimpan: ' + err.message, 'danger');
      btn.disabled = false; btn.textContent = 'Simpan';
    }
  };
  const btnHapus = isi.querySelector('#btnHapus');
  if (btnHapus) btnHapus.onclick = async () => {
    if (!(await konfirmasi('Hapus transaksi ini beserta lampirannya?'))) return;
    await hapusTransaksi(ubah.uuid);
    toast('Transaksi dihapus.', 'success');
    location.replace('#/transaksi?proyek=' + ubah.proyek_uuid);
  };
}

function tampilkanGambar(src) {
  const m = document.createElement('div');
  m.className = 'penampil';
  m.innerHTML = `<img src="${src}" alt=""><button type="button">✕</button>`;
  m.onclick = () => m.remove();
  document.body.append(m);
}
