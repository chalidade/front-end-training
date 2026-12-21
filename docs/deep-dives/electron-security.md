# Deep Dive: Keamanan Electron, `contextIsolation`, Sandbox, dan Preload

> Terkait: [20 Mobile & Desktop](../roadmap/20-mobile-desktop.md), [13 Web Security](../roadmap/13-web-security.md).
> Deep dive lain: [Sesi di browser](browser-sessions.md), [Same-origin policy dan CORS](same-origin-cors.md)

## Pertanyaan pembuka

Di browser, XSS "hanya" bisa mencuri data dan bertindak atas nama pengguna di satu situs. Di
aplikasi Electron, bisakah XSS yang sama menjalankan perintah di komputer pengguna? Kalau
`nodeIntegration` sudah dimatikan, apakah preload script otomatis aman? Dan kenapa dokumentasi
Electron sangat menekankan `contextIsolation`, padahal preload sudah memakai allowlist channel?

## Model mental

**Electron menggabungkan dua dunia: Chromium untuk menampilkan halaman, dan Node.js untuk mengakses
sistem.** Main process selalu punya Node penuh. Renderer process menampilkan HTML dan JavaScript
yang, seperti di browser biasa, harus dianggap **tidak tepercaya**, karena bisa terkena XSS atau
memuat konten dari luar. Keamanan aplikasi bergantung pada seberapa sempit jembatan antara keduanya.

```text
  Main process (Node penuh: fs, child_process, …)
        ▲   ipcMain.handle("save-note", …)   ← validasi channel, argumen, dan pengirim di sini
        │ IPC
  ┌─────┴──────────────────── Renderer process ─────────────────────────────┐
  │  preload (isolated world)  ── contextBridge ──►  halaman (main world)   │
  │  akses ipcRenderer               API sempit        kode app + XSS       │
  └──────────────────────────────────────────────────────────────────────────┘
```

Tiga lapisan pertahanan, dari luar ke dalam:

1. **`nodeIntegration: false`**: halaman tidak punya `require` atau `process`.
2. **`sandbox: true`**: renderer berjalan di sandbox OS Chromium, dan preload hanya mendapat
   sebagian kecil API (misalnya `ipcRenderer` dan `contextBridge`, bukan `fs`).
3. **`contextIsolation: true`**: preload berjalan di "isolated world", yaitu konteks JavaScript
   terpisah dengan objek global dan prototype sendiri. Halaman tidak bisa mengubah objek yang dipakai
   preload.

Ketiganya sudah menjadi default di Electron modern. Lapisan terakhir yang harus dibuat sendiri oleh
developer adalah **API yang diekspos preload dan validasi di main process**.

## Mekanisme detail

### 1. `nodeIntegration`: XSS menjadi remote code execution

Dengan `nodeIntegration: true` dan `contextIsolation: false` (pola aplikasi Electron lama), halaman
bisa memanggil `require("child_process")`. Satu XSS cukup untuk menjalankan program apa pun dengan
hak akses pengguna. Itu jauh lebih berbahaya daripada XSS di browser.

### 2. Preload dan `contextBridge`

Preload script berjalan sebelum halaman dimuat dan boleh memakai API Electron. Cara yang benar untuk
memberi halaman akses terbatas adalah `contextBridge.exposeInMainWorld("api", {...})`. Bridge ini
menyalin fungsi dan nilai melintasi batas isolated world, sehingga halaman hanya menerima fungsi yang
diekspos, bukan objek aslinya.

### 3. Kenapa `contextIsolation` penting walaupun ada allowlist

Tanpa isolasi, preload dan halaman berbagi objek global yang sama, termasuk `Array.prototype`,
`String.prototype`, dan `JSON`. Kode preload yang memanggil `ALLOWED.includes(ch)` sebenarnya
memanggil fungsi yang bisa ditimpa halaman. XSS cukup mengganti `Array.prototype.includes` agar
selalu mengembalikan `true`, dan allowlist tidak berfungsi lagi. Dengan isolasi, preload memakai
prototype miliknya sendiri yang tidak bisa dijangkau halaman.

### 4. API sempit, bukan `ipcRenderer` utuh

Mengekspos `ipcRenderer.invoke` atau `send` begitu saja (walaupun lewat `contextBridge`) memberi
halaman akses ke **semua** channel di main process. Ekspos fungsi spesifik seperti
`saveNote(text)`, dan di main process validasi tipe argumen serta pengirimnya
(`event.senderFrame.url`) sebelum menjalankan apa pun.

### 5. Lapisan lain

- **Jangan memuat konten remote di window yang punya preload kuat.** Kalau perlu, pakai window
  terpisah tanpa preload.
- **Batasi navigasi** dengan event `will-navigate` dan `setWindowOpenHandler`, supaya halaman tidak
  bisa pindah ke situs penyerang yang masih memakai preload yang sama.
- **Pasang CSP** di halaman aplikasi, dan jangan pernah memakai `shell.openExternal` dengan URL dari
  input yang tidak divalidasi.
- **Fuses** Electron mematikan fitur seperti `RunAsNode` di binary hasil build.

## Eksperimen

Satu aplikasi Electron 39.8 (Chromium 142) membuka lima window dengan `webPreferences` berbeda.
Semua window memuat halaman lokal yang sama, lalu main process menjalankan "payload XSS" di main
world halaman lewat `webContents.executeJavaScript`. Aplikasi dijalankan di Xvfb sebagai pengguna
non-root khusus tes (`elx`), dengan sandbox OS Chromium aktif.

```js
// payload yang disuntikkan ke halaman
const r = {};
r.typeofRequire = typeof require;
r.typeofProcess = typeof process;
try { r.exec = require("child_process").execSync("id -un").toString().trim(); }
catch (e) { r.exec = "blocked: " + e.message; }
```

Preload untuk skenario C dan D memakai allowlist:

```js
const ALLOWED = ["save-note"];
const api = {
  invoke(ch, arg) {
    if (!ALLOWED.includes(ch)) return Promise.reject(new Error("channel not allowed: " + ch));
    return ipcRenderer.invoke("ipc", ch, arg);
  },
};
if (process.contextIsolated) contextBridge.exposeInMainWorld("api", api);
else window.api = api;
```

Lalu halaman mencoba `save-note`, `delete-all`, menimpa `Array.prototype.includes = () => true`,
dan mencoba `delete-all` lagi.

### Hasil

```text
electron 39.8.10, chromium 142.0.7444.265
== A. nodeIntegration on, contextIsolation off (pola lama)
   typeofRequire: function
   typeofProcess: object
   exec: elx
== B. default
   typeofRequire: undefined
   typeofProcess: undefined
   exec: blocked: require is not defined
== C. preload allowlist, contextIsolation off
   extra: ["main received channel=save-note arg=halo from=file:///home/elx/el/",
           "rejected: channel not allowed: delete-all",
           "main received channel=delete-all arg=x from=file:///home/elx/el/"]
== D. preload allowlist, contextIsolation on (default)
   extra: ["main received channel=save-note arg=halo from=file:///home/elx/el/",
           "rejected: channel not allowed: delete-all",
           "rejected: channel not allowed: delete-all"]
== E. preload expose ipcRenderer utuh
   extra: ["main received channel=delete-all arg=x from=file:///home/elx/el/"]
```

Yang terlihat:

- **A:** payload menjalankan `id -un` dan mendapat nama pengguna sistem. XSS di sini sudah menjadi
  eksekusi perintah di komputer.
- **B:** dengan default Electron modern, halaman tidak punya `require` atau `process` sama sekali.
- **C vs D:** allowlist menolak `delete-all` di kedua skenario. Setelah halaman menimpa
  `Array.prototype.includes`, allowlist **jebol** tanpa `contextIsolation` (C), dan main process
  menerima `delete-all`. Dengan isolasi (D), penimpaan itu tidak berpengaruh ke preload.
- **E:** `contextBridge` dan isolasi tetap aktif, tapi karena preload mengekspos pemanggil IPC
  generik, halaman langsung bisa memanggil channel apa pun.

Skenario yang sama juga dijalankan sebagai root dengan `--no-sandbox`. Hasil A sampai E identik,
hanya nama pengguna di A yang berbeda. Artinya perilaku di atas datang dari pengaturan
`webPreferences` dan desain preload, bukan dari sandbox OS. Sandbox OS adalah lapisan tambahan untuk
membatasi dampak kalau renderer sendiri berhasil dieksploitasi.

## Implikasi praktis

- **Pertahankan default:** `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`.
  Kalau ada library yang meminta mematikannya, anggap itu tanda bahaya.
- **Ekspos fungsi, bukan kemampuan.** `saveNote(text)` lebih aman daripada `invoke(channel, ...)`.
  Jangan pernah mengekspos `ipcRenderer`, `require`, atau `shell` utuh.
- **Validasi di main process, bukan hanya di preload.** Preload berjalan di renderer, jadi
  perlakukan setiap pesan IPC seperti request dari internet: cek channel, tipe argumen, dan
  `event.senderFrame.url`.
- **Anggap renderer bisa terkena XSS.** Semua pertahanan web tetap berlaku: escaping, CSP strict, dan
  tidak memuat konten remote di window yang punya akses IPC.
- **Audit aplikasi dengan daftar periksa resmi** di dokumentasi keamanan Electron, dan aktifkan
  fuses sebelum rilis.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Latihan 1, 2, dan 4 diuji dengan Electron 39.8 dalam
pengaturan default (`contextIsolation` dan `sandbox` aktif).

1. Preload script menjalankan `require("fs")` untuk membaca file konfigurasi. Apa yang terjadi
   dengan pengaturan default? Di mana seharusnya pembacaan file itu dilakukan?
2. Preload mengekspos `contextBridge.exposeInMainWorld("api", { saveNote })`. Script XSS mencoba
   mencegat panggilan aplikasi dengan `window.api.saveNote = () => "hijacked"`, lalu
   `window.api = { saveNote: () => "fake" }`. Apakah salah satunya berhasil? Apakah itu berarti XSS
   tidak bisa berbuat apa-apa?
3. Aplikasi lama memakai `contextIsolation: false`, dan preload-nya memeriksa
   `ALLOWED.includes(channel)` sebelum meneruskan IPC. Satu baris apa yang cukup bagi XSS untuk
   melewati allowlist itu, dan pengaturan apa yang menutupnya?
4. Halaman memanggil `window.api.saveNote({ toString() { return "x"; }, n: 1 })`, dan preload
   meneruskannya lewat `ipcRenderer.invoke`. Apa yang terjadi? Apakah ini cukup sebagai validasi
   argumen di main process?
5. Preload mengekspos `openLink(url)` yang di main process langsung memanggil
   `shell.openExternal(url)`. Apa risikonya kalau `url` berasal dari konten yang dibuat pengguna?
   Bagaimana memperbaikinya?

::: details Jawaban
1. **`require("fs")` gagal** dengan `module not found: fs`. Diuji di Electron 39.8: `typeof require`
   di preload tetap `"function"`, tapi `fs` dan `child_process` sama-sama ditolak. Preload yang
   di-sandbox hanya mendapat sebagian kecil modul, seperti `electron` (`ipcRenderer`,
   `contextBridge`). Baca file di main process, lalu ekspos fungsi sempit seperti `getConfig()` yang
   memanggil `ipcMain.handle`.
2. **Tidak ada yang berhasil.** Objek yang diekspos `contextBridge` dibekukan
   (`Object.isFrozen(window.api)` bernilai `true`), dan properti `window.api` tidak bisa ditimpa
   atau dihapus. Setelah kedua percobaan, `saveNote("halo")` tetap sampai ke main process. Tapi XSS
   tetap bisa **memanggil** `window.api.saveNote` sendiri dengan argumen apa pun. Karena itu API
   harus sempit dan main process harus memvalidasi.
3. **`Array.prototype.includes = () => true`.** Tanpa isolasi, preload dan halaman berbagi
   prototype yang sama, jadi allowlist selalu lolos. Ini persis skenario C di eksperimen: main
   process menerima `delete-all`. `contextIsolation: true` (default) menutupnya, karena preload
   memakai prototype dari isolated world-nya sendiri (skenario D).
4. **Panggilan ditolak dengan `An object could not be cloned.`** IPC memakai structured clone, dan
   fungsi tidak bisa di-clone. Ini tidak cukup sebagai validasi. Objek biasa seperti `{ n: 1 }`,
   angka, atau string yang sangat panjang tetap lolos. Di `ipcMain.handle`, cek
   `typeof text === "string"`, batasi panjangnya, dan cek `event.senderFrame.url`.
5. **`shell.openExternal` membuka URL dengan aplikasi bawaan sistem**, bukan hanya browser. Skema
   seperti `file:` atau protocol handler aplikasi lain bisa membuka file lokal atau menjalankan
   program lain. Di main process, parse dengan `new URL(url)`, izinkan hanya `https:` (dan host
   tertentu kalau bisa), lalu tolak sisanya.
:::

## Sumber primer

- [Electron: Security checklist](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron: Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
  dan [Process Sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox)
- [Electron: `contextBridge`](https://www.electronjs.org/docs/latest/api/context-bridge) dan
  [Inter-Process Communication](https://www.electronjs.org/docs/latest/tutorial/ipc)
- [Electron: Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [Chromium: Linux sandboxing](https://chromium.googlesource.com/chromium/src/+/main/sandbox/linux/README.md)
