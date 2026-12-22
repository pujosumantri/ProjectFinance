// Dijalankan di GitHub Actions setelah "npx cap add android":
// menyesuaikan proyek Android bawaan Capacitor untuk Profin.
import fs from 'node:fs';
import path from 'node:path';

const APP = 'android/app';
const RES = path.join(APP, 'src/main/res');
const ubah = (file, fn) => { const s = fs.readFileSync(file, 'utf8'); const t = fn(s); if (t !== s) fs.writeFileSync(file, t); };
const salin = (dari, ke) => {
  for (const f of fs.readdirSync(dari, { withFileTypes: true })) {
    const a = path.join(dari, f.name), b = path.join(ke, f.name);
    if (f.isDirectory()) { fs.mkdirSync(b, { recursive: true }); salin(a, b); } else fs.copyFileSync(a, b);
  }
};

// 1) Ikon & layar pembuka
for (const d of fs.readdirSync(RES)) {
  if (/^drawable-(land|port)-/.test(d)) fs.rmSync(path.join(RES, d, 'splash.png'), { force: true });
}
salin('android-config/res', RES);

// 2) Izinkan server http:// (mis. XAMPP di jaringan lokal) selain https://
ubah(path.join(APP, 'src/main/AndroidManifest.xml'), s =>
  s.includes('usesCleartextTraffic') ? s : s.replace('<application', '<application\n        android:usesCleartextTraffic="true"'));

// 3) Tanda tangan APK tetap (agar update bisa dipasang di atas versi lama tanpa kehilangan data),
//    nomor versi dari nomor build GitHub, dan tanpa minify (aman untuk plugin SQLite)
fs.copyFileSync('android-config/profin-release.jks', path.join(APP, 'profin-release.jks'));
ubah(path.join(APP, 'build.gradle'), s => {
  if (s.includes('signingConfigs')) return s;
  s = s.replace(/versionCode \d+/, 'versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInteger()')
       .replace(/versionName "[^"]*"/, 'versionName = "1.0." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")')
       .replace('minifyEnabled true', 'minifyEnabled false');
  return s.replace(/buildTypes \{\s*release \{/, `signingConfigs {
        release {
            storeFile = file("profin-release.jks")
            storePassword = System.getenv("PROFIN_KEYSTORE_PASSWORD") ?: "uDskeHA8B6kBgieuVFFn0wMo"
            keyAlias = "profin"
            keyPassword = System.getenv("PROFIN_KEYSTORE_PASSWORD") ?: "uDskeHA8B6kBgieuVFFn0wMo"
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.release`);
});
console.log('Proyek Android disiapkan untuk Profin.');
