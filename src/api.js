// Panggilan ke server (api.php). Di Android memakai HTTP native (tanpa masalah CORS).
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { meta } from './db.js';

export class ApiError extends Error {
  constructor(pesan, { kode = null, status = 0, jaringan = false } = {}) {
    super(pesan);
    this.kode = kode;          // 'token' = perlu login ulang
    this.status = status;
    this.jaringan = jaringan;  // true = server tidak bisa dihubungi
  }
}

export function rapikanUrl(u) {
  u = String(u || '').trim().replace(/\/+$/, '').replace(/\/(api|index|login)\.php$/i, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
}

export async function panggil(aksi, { method = 'GET', data = null, query = {}, server = null, token = undefined, timeout = 30000 } = {}) {
  const base = rapikanUrl(server || await meta.get('server_url'));
  if (!base) throw new ApiError('Alamat server belum diisi.');
  const tok = token === undefined ? await meta.get('token') : token;
  const qs = new URLSearchParams({ aksi, ...query }).toString();
  const url = `${base}/api.php?${qs}`;
  const headers = { Accept: 'application/json' };
  if (data !== null) headers['Content-Type'] = 'application/json';
  if (tok) headers.Authorization = 'Bearer ' + tok;

  let status, body;
  try {
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.request({
        url, method, headers, data: data ?? undefined,
        connectTimeout: Math.min(timeout, 15000), readTimeout: timeout, responseType: 'json',
      });
      status = r.status;
      body = typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data;
    } else {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeout);
      const r = await fetch(url, { method, headers, body: data !== null ? JSON.stringify(data) : undefined, signal: ctl.signal });
      clearTimeout(t);
      status = r.status;
      const teks = await r.text();
      try { body = JSON.parse(teks); } catch (e) { body = { galat: 'Jawaban server bukan JSON: ' + teks.slice(0, 120) }; }
    }
  } catch (e) {
    throw new ApiError('Server tidak bisa dihubungi. Periksa internet atau alamat server.', { jaringan: true });
  }
  if (status === 401) throw new ApiError(body?.galat || 'Perlu login ulang.', { kode: 'token', status });
  if (status < 200 || status >= 300 || body?.ok === false) {
    throw new ApiError(body?.galat || `Server menjawab HTTP ${status}`, { status, jaringan: status >= 500 || status === 0 });
  }
  return body;
}
