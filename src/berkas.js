// Penyimpanan file lampiran di HP, kamera, dan membuka/membagikan file
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Camera, EncodingType } from '@capacitor/camera';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import { blobKeBase64, base64KeBlob } from './util.js';

const EKST = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
export const MIME_OK = Object.keys(EKST);
const native = () => Capacitor.isNativePlatform();

async function bacaBase64(path, directory = Directory.Data) {
  const r = await Filesystem.readFile({ path, directory });
  return r.data instanceof Blob ? await blobKeBase64(r.data) : r.data;
}

export async function simpanLampiran(uuid, mime, base64) {
  const path = `lampiran/${uuid}.${EKST[mime] || 'bin'}`;
  await Filesystem.writeFile({ path, data: base64, directory: Directory.Data, recursive: true });
  return path;
}
export async function bacaLampiran(path) {
  return bacaBase64(path);
}
export async function hapusFileLampiran(path) {
  if (!path) return;
  try { await Filesystem.deleteFile({ path, directory: Directory.Data }); } catch (e) { /* sudah tidak ada */ }
}

/** Data URL untuk ditampilkan sebagai gambar. */
export async function dataUrlLampiran(path, mime) {
  return `data:${mime};base64,${await bacaBase64(path)}`;
}

/** Buka PDF / gambar dengan aplikasi lain di HP. */
export async function bukaDiLuar(path, mime, nama) {
  if (!native()) {
    const url = URL.createObjectURL(base64KeBlob(await bacaBase64(path), mime));
    window.open(url, '_blank');
    return;
  }
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Data });
  try {
    await FileOpener.open({ filePath: uri, contentType: mime });
  } catch (e) {
    await Share.share({ title: nama || 'Lampiran', files: [uri] });
  }
}

/**
 * Perkecil foto (sisi terpanjang 1920 px, JPEG 85%) agar hemat ruang & cepat dikirim.
 * Mengembalikan { blob, mime, nama }.
 */
export function perkecilFoto(file, nama) {
  const mime = file.type || 'application/octet-stream';
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return Promise.resolve({ blob: file, mime, nama });
  return new Promise(resolve => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const skala = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
      if (skala === 1 && file.size < 1.5 * 1048576) return resolve({ blob: file, mime, nama });
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * skala);
      c.height = Math.round(img.naturalHeight * skala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => {
        if (!b || b.size >= file.size) return resolve({ blob: file, mime, nama });
        resolve({ blob: b, mime: 'image/jpeg', nama: nama.replace(/\.\w+$/, '') + '.jpg' });
      }, 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve({ blob: file, mime, nama }); };
    img.src = url;
  });
}

/** Ambil foto dari kamera. Mengembalikan File, atau null bila dibatalkan. */
export async function ambilFotoKamera() {
  const r = await Camera.takePhoto({
    quality: 85, targetWidth: 1920, targetHeight: 1920, correctOrientation: true,
    encodingType: EncodingType.JPEG, saveToGallery: false, editable: 'no',
  });
  if (!r?.webPath) return null;
  const blob = await (await fetch(r.webPath)).blob();
  const d = new Date();
  const nama = `foto_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.jpg`;
  return new File([blob], nama, { type: 'image/jpeg' });
}

/** Simpan backup ke HP lalu tawarkan dibagikan (Google Drive, WhatsApp, dll). */
export function simpanDanBagikanBackup(nama, base64) {
  return simpanDanBagikanFile(nama, base64, 'application/gzip', 'Backup Profin');
}

export async function simpanDanBagikanFile(nama, base64, mime, judul) {
  if (!native()) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(base64KeBlob(base64, mime));
    a.download = nama;
    a.click();
    return 'diunduh browser';
  }
  let lokasi = '';
  try {
    await Filesystem.writeFile({ path: `Profin/${nama}`, data: base64, directory: Directory.Documents, recursive: true });
    lokasi = `Documents/Profin/${nama}`;
  } catch (e) { /* sebagian HP menolak menulis ke Documents */ }
  const tmp = await Filesystem.writeFile({ path: nama, data: base64, directory: Directory.Cache });
  try {
    await Share.share({ title: judul, text: nama, files: [tmp.uri], dialogTitle: 'Simpan ' + judul.toLowerCase() + ' ke…' });
  } catch (e) { /* dibatalkan */ }
  return lokasi;
}
