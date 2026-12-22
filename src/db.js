// Database lokal di HP: SQLite (plugin @capacitor-community/sqlite).
// Di browser (untuk uji coba) memakai sql.js yang disimpan di localStorage.
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';

const NAMA_DB = 'profin';
let impl = null;

const SKEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS pemilik_modal (
  uuid TEXT PRIMARY KEY, nama TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 0, diubah_at TEXT,
  _dirty INTEGER NOT NULL DEFAULT 0, _hapus INTEGER NOT NULL DEFAULT 0, _galat TEXT);
CREATE TABLE IF NOT EXISTS proyek (
  uuid TEXT PRIMARY KEY, nama TEXT NOT NULL, owner_uuid TEXT,
  rev INTEGER NOT NULL DEFAULT 0, diubah_at TEXT,
  _dirty INTEGER NOT NULL DEFAULT 0, _hapus INTEGER NOT NULL DEFAULT 0, _galat TEXT);
CREATE TABLE IF NOT EXISTS transaksi (
  uuid TEXT PRIMARY KEY, tanggal TEXT NOT NULL, jam TEXT, jenis TEXT NOT NULL,
  nilai REAL NOT NULL, keterangan TEXT NOT NULL, peserta TEXT,
  proyek_uuid TEXT NOT NULL, coa TEXT NOT NULL, pemilik_uuid TEXT,
  rev INTEGER NOT NULL DEFAULT 0, diubah_at TEXT,
  _dirty INTEGER NOT NULL DEFAULT 0, _hapus INTEGER NOT NULL DEFAULT 0, _galat TEXT);
CREATE INDEX IF NOT EXISTS idx_trx_proyek ON transaksi (proyek_uuid);
CREATE INDEX IF NOT EXISTS idx_trx_tgl ON transaksi (tanggal, jam);
CREATE TABLE IF NOT EXISTS lampiran (
  uuid TEXT PRIMARY KEY, transaksi_uuid TEXT NOT NULL, nama_asli TEXT, mime TEXT, ukuran INTEGER,
  rev INTEGER NOT NULL DEFAULT 0, diubah_at TEXT,
  _dirty INTEGER NOT NULL DEFAULT 0, _hapus INTEGER NOT NULL DEFAULT 0, _galat TEXT,
  _file TEXT, _unggah INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_lamp_trx ON lampiran (transaksi_uuid);
`;

// ------------------------------------------------------------------ Android (SQLite asli)
async function bukaNative() {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  try { await sqlite.checkConnectionsConsistency(); } catch (e) { /* abaikan */ }
  const ada = (await sqlite.isConnection(NAMA_DB, false)).result;
  const conn = ada
    ? await sqlite.retrieveConnection(NAMA_DB, false)
    : await sqlite.createConnection(NAMA_DB, false, 'no-encryption', 1, false);
  await conn.open();
  return {
    async exec(sql) { await conn.execute(sql, false); },
    async run(sql, p = []) {
      const r = await conn.run(sql, p, false);
      return { changes: r?.changes?.changes ?? 0 };
    },
    async all(sql, p = []) { return (await conn.query(sql, p)).values || []; },
    async batch(list) {
      if (!list.length) return;
      await conn.executeSet(list.map(([statement, values]) => ({ statement, values: values || [] })), true);
    },
  };
}

// ------------------------------------------------------------------ Browser (uji coba)
function muatScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat ' + src));
    document.head.append(s);
  });
}
async function bukaWeb() {
  await muatScript('vendor/sql-wasm.js');
  const SQL = await window.initSqlJs({ locateFile: f => 'vendor/' + f });
  let simpanan = null;
  try { simpanan = localStorage.getItem('profin_db'); } catch (e) { /* mode privat */ }
  const db = simpanan
    ? new SQL.Database(Uint8Array.from(atob(simpanan), c => c.charCodeAt(0)))
    : new SQL.Database();
  let t;
  const simpan = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      try {
        const u = db.export();
        let s = '';
        for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        localStorage.setItem('profin_db', btoa(s));
      } catch (e) { console.warn('Gagal menyimpan DB uji', e); }
    }, 200);
  };
  const all = (sql, p = []) => {
    const st = db.prepare(sql);
    st.bind(p.map(v => (v === undefined ? null : v)));
    const rows = [];
    while (st.step()) rows.push(st.getAsObject());
    st.free();
    return rows;
  };
  return {
    async exec(sql) { db.exec(sql); simpan(); },
    async run(sql, p = []) { db.run(sql, p.map(v => (v === undefined ? null : v))); simpan(); return { changes: db.getRowsModified() }; },
    async all(sql, p = []) { return all(sql, p); },
    async batch(list) {
      db.exec('BEGIN');
      try {
        for (const [s, v] of list) db.run(s, (v || []).map(x => (x === undefined ? null : x)));
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      simpan();
    },
  };
}

export async function bukaDb() {
  if (impl) return impl;
  impl = Capacitor.isNativePlatform() ? await bukaNative() : await bukaWeb();
  await impl.exec(SKEMA);
  return impl;
}

export const db = {
  run: (s, p) => impl.run(s, p),
  all: (s, p) => impl.all(s, p),
  get: async (s, p) => (await impl.all(s, p))[0] || null,
  batch: list => impl.batch(list),
  exec: s => impl.exec(s),
};

// ------------------------------------------------------------------ meta (pengaturan & status)
export const meta = {
  async get(k, def = null) {
    const r = await db.get('SELECT v FROM meta WHERE k = ?', [k]);
    return r ? r.v : def;
  },
  async set(k, v) {
    if (v === null || v === undefined) return db.run('DELETE FROM meta WHERE k = ?', [k]);
    const ada = await db.get('SELECT 1 AS x FROM meta WHERE k = ?', [k]);
    return ada ? db.run('UPDATE meta SET v = ? WHERE k = ?', [String(v), k])
               : db.run('INSERT INTO meta (k, v) VALUES (?, ?)', [k, String(v)]);
  },
  async json(k) { const v = await this.get(k); try { return v ? JSON.parse(v) : null; } catch (e) { return null; } },
};

/** Hapus seluruh data lokal (saat logout / ganti akun). */
export async function kosongkanDb(kecuali = ['server_url']) {
  const simpan = {};
  for (const k of kecuali) simpan[k] = await meta.get(k);
  await db.batch([
    ['DELETE FROM lampiran'], ['DELETE FROM transaksi'], ['DELETE FROM proyek'],
    ['DELETE FROM pemilik_modal'], ['DELETE FROM meta'],
  ]);
  for (const k of kecuali) if (simpan[k] !== null) await meta.set(k, simpan[k]);
}
