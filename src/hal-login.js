import { Capacitor } from '@capacitor/core';
import { db, meta, kosongkanDb } from './db.js';
import { panggil, rapikanUrl } from './api.js';
import { sinkron, jumlahTertunda } from './sinkron.js';
import { esc, toast, konfirmasi, uuid } from './util.js';

export async function halLogin(isi) {
  const server = (await meta.get('server_url')) || 'https://omniapp.my.id/profin';
  const userLama = await meta.get('username');
  const modeLokal = (await meta.get('mode')) === 'lokal';
  const userLokal = modeLokal ? await meta.json('user') : null;

  isi.innerHTML = `
    <div class="hal-login">
      <div class="logo">Profin</div>
      <p class="text-muted text-center mb-4">Keuangan proyek · tetap jalan tanpa internet</p>
      ${modeLokal ? `<div class="alert alert-info small">Data yang sudah Anda catat di HP ini akan dikirim ke server setelah login. Gunakan akun <b>admin</b> agar semua data (termasuk pemilik modal) diterima server.</div>` : ''}
      <form id="frm" class="kartu-login">
        <label class="form-label">Alamat server</label>
        <input type="url" name="server" class="form-control mb-3" required value="${esc(server)}" autocapitalize="none">
        <label class="form-label">Username</label>
        <input type="text" name="username" class="form-control mb-3" required autocapitalize="none" value="${esc(userLama || '')}">
        <label class="form-label">Password</label>
        <input type="password" name="password" class="form-control mb-4" required>
        <button class="btn btn-primary w-100" id="btn">${modeLokal ? 'Hubungkan ke server' : 'Masuk'}</button>
        ${userLama ? '<p class="small text-muted mt-3 mb-0">Data di HP tetap tersimpan. Setelah login, perubahan yang belum terkirim langsung disinkronkan.</p>' : ''}
      </form>
      ${modeLokal ? `<a href="#/saldo" class="btn btn-link mt-3">‹ Kembali mencatat tanpa server</a>` : (!userLama ? `
      <div class="kartu-login mt-3">
        <div class="fw-semibold mb-1">Server belum bisa diakses?</div>
        <p class="small text-muted mb-2">Mulai mencatat sekarang. Data disimpan di HP ini dan dikirim ke server nanti, saat server sudah siap.</p>
        <form id="frmLokal" class="d-flex gap-2">
          <input type="text" name="nama" class="form-control" placeholder="Nama Anda" required>
          <button class="btn btn-outline-primary text-nowrap">Mulai tanpa server</button>
        </form>
      </div>` : '')}
    </div>`;

  // ---------------------------------------------------------------- mode tanpa server
  const frmLokal = isi.querySelector('#frmLokal');
  if (frmLokal) frmLokal.onsubmit = async e => {
    e.preventDefault();
    const nama = e.target.nama.value.trim();
    if (!nama) return;
    await meta.set('mode', 'lokal');
    // Admin di HP sendiri: bisa membuat proyek & pemilik modal. Diganti akun server saat login nanti.
    await meta.set('user', JSON.stringify({ uuid: uuid(), username: '', nama, role: 'admin' }));
    toast('Mode tanpa server aktif. Data tersimpan di HP ini.', 'success');
    location.hash = '#/saldo';
  };

  // ---------------------------------------------------------------- login ke server
  isi.querySelector('#frm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const url = rapikanUrl(f.server.value);
    const username = f.username.value.trim();
    const btn = isi.querySelector('#btn');
    btn.disabled = true; btn.textContent = 'Menghubungi server…';
    try {
      const r = await panggil('login', {
        method: 'POST', server: url, token: null,
        data: { username, password: f.password.value, perangkat: Capacitor.isNativePlatform() ? 'Android' : 'Browser' },
      });
      if (modeLokal) {
        // Data yang dicatat tanpa server: proyek "milik saya" dialihkan ke akun server
        if (userLokal?.uuid) await db.run('UPDATE proyek SET owner_uuid = ? WHERE owner_uuid = ?', [r.user.uuid, userLokal.uuid]);
        await meta.set('mode', null);
        await meta.set('server_id', null);
        if (r.user.role !== 'admin') {
          toast('Catatan: akun ini bukan admin, pemilik modal baru dari HP tidak akan diterima server.', 'warning');
        }
      } else if (userLama && userLama !== r.user.username) {
        // Ganti akun: data HP milik akun lain harus dikosongkan dulu
        const { tertunda } = await jumlahTertunda();
        const ok = await konfirmasi(`HP ini berisi data akun "${userLama}"${tertunda ? ` (${tertunda} perubahan BELUM terkirim)` : ''}.\n\nHapus data tersebut dan lanjut sebagai "${r.user.username}"?`);
        if (!ok) throw new Error('Login dibatalkan.');
        await kosongkanDb([]);
      }
      await meta.set('server_url', url);
      await meta.set('token', r.token);
      await meta.set('username', r.user.username);
      await meta.set('user', JSON.stringify(r.user));
      toast(modeLokal ? 'Terhubung. Mengirim data dari HP ke server…' : 'Login berhasil. Menyinkronkan…', 'success');
      location.hash = '#/saldo';
      sinkron();
    } catch (err) {
      toast(err.message, 'danger');
      btn.disabled = false; btn.textContent = modeLokal ? 'Hubungkan ke server' : 'Masuk';
    }
  };
}
