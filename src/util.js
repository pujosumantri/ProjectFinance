// Fungsi bantu umum
export const COA = { pinjaman_modal: 'Pinjaman Modal', kas: 'Kas', bank: 'Bank' };
export const JENIS = { penerimaan: 'Penerimaan', pengeluaran: 'Pengeluaran' };
export const MAX_LAMPIRAN_MB = 10;

export function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Waktu UTC "YYYY-MM-DD HH:MM:SS.mmm" (format yang sama dengan server). */
export function waktuUtc(d = new Date()) {
  return d.toISOString().replace('T', ' ').replace('Z', '').slice(0, 23);
}

export function hariIni() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function jamSekarang() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function rupiah(n) {
  n = Number(n) || 0;
  const neg = n < 0; n = Math.abs(n);
  const bulat = Math.round(n * 100) / 100;
  const [a, b] = bulat.toFixed(2).split('.');
  const ribuan = a.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + 'Rp ' + ribuan + (b !== '00' ? ',' + b : '');
}

export function tglIndo(s, pendek = false) {
  if (!s) return '–';
  const [y, m, d] = s.slice(0, 10).split('-');
  return pendek ? `${d}/${m}/${y.slice(2)}` : `${d}/${m}/${y}`;
}

/** "1.500.000,50" -> 1500000.5 */
export function parseNilai(s) {
  const t = String(s ?? '').replace(/[^\d,]/g, '').replace(',', '.');
  return t === '' ? NaN : Number(t);
}
export function formatNilaiInput(v) {
  v = String(v).replace(/[^\d,]/g, '');
  let [a, b] = v.split(',');
  a = (a || '').replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return b !== undefined ? a + ',' + b.slice(0, 2) : a;
}
export function nilaiKeInput(n) {
  n = Number(n) || 0;
  const bulat = Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
  return formatNilaiInput(bulat);
}

export function ukuranFile(b) {
  return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
}

export function relatif(isoUtc) {
  if (!isoUtc) return 'belum pernah';
  const t = new Date(isoUtc.replace(' ', 'T') + 'Z').getTime();
  const dtk = Math.round((Date.now() - t) / 1000);
  if (dtk < 60) return 'baru saja';
  if (dtk < 3600) return Math.floor(dtk / 60) + ' menit lalu';
  if (dtk < 86400) return Math.floor(dtk / 3600) + ' jam lalu';
  return Math.floor(dtk / 86400) + ' hari lalu';
}

let toastTimer;
export function toast(pesan, jenis = 'dark') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.append(el);
  }
  el.className = `toast-pesan bg-${jenis}`;
  el.textContent = pesan;
  el.classList.add('tampil');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('tampil'), 3500);
}

export function konfirmasi(pesan) {
  return Promise.resolve(window.confirm(pesan));
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function blobKeBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
export function base64KeBlob(b64, mime) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime });
}
