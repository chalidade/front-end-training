# Deep Dive: Isi `node_modules`, Hoisting, Phantom Dependency, dan Store pnpm

> Terkait: [06 Package Managers](../roadmap/06-package-managers.md), [09 Build Tools](../roadmap/09-build-tools.md).
> Deep dive lain: [Module bundler dari nol](module-bundler.md)

## Pertanyaan pembuka

Proyek hanya punya satu dependensi, `express`. Kenapa `require("debug")` berhasil padahal `debug`
tidak ada di `package.json`? Kenapa kode yang sama gagal setelah pindah ke pnpm? Kenapa satu proyek
bisa punya empat salinan `debug` versi yang sama? Dan kalau pnpm menaruh setiap package di folder
`.pnpm` yang panjang, bagaimana Node masih bisa menemukannya?

## Model mental

**Package manager tidak mengubah cara Node mencari module. Ia hanya mengatur susunan folder supaya
pencarian itu menemukan versi yang benar.** Node memakai satu aturan sederhana: mulai dari folder
file yang memanggil `require`, cari `node_modules/<nama>`, lalu naik satu folder dan ulangi sampai
root. Semua perbedaan npm dan pnpm berasal dari bagaimana masing-masing menyusun folder untuk aturan
itu.

```text
  npm (hoisting, flat)                        pnpm (isolated, symlink)
  node_modules/                               node_modules/
  ├── express/                                ├── express ─► .pnpm/express@4.21.2/node_modules/express
  ├── debug/        ← milik express,          └── .pnpm/
  │                   tapi terlihat oleh app       ├── express@4.21.2/node_modules/
  ├── body-parser/                                  │   ├── express/   (hardlink ke store)
  └── ... 64 lainnya                                │   ├── debug ─► ../../debug@2.6.9/node_modules/debug
                                                    │   └── ... dependensi express saja
                                                    └── debug@2.6.9/node_modules/debug/
```

Akibatnya:

1. **npm meratakan pohon dependensi** (hoisting) supaya sedikit duplikasi. Efek sampingnya, kode
   aplikasi bisa me-`require` package yang tidak dideklarasikan: **phantom dependency**.
2. **pnpm hanya menaruh dependensi langsung di `node_modules` teratas.** Setiap package hanya
   "melihat" dependensinya sendiri, lewat symlink. Phantom dependency langsung gagal.
3. **Isi file pnpm disimpan sekali di store global yang dialamati berdasarkan hash konten**, lalu
   di-hardlink ke setiap proyek. Proyek kedua yang memakai versi yang sama tidak menyalin apa pun.

## Mekanisme detail

### 1. Algoritma resolusi Node

Untuk `require("debug")` dari `/app/src/index.js`, Node mencoba `/app/src/node_modules/debug`,
`/app/node_modules/debug`, `/node_modules/debug`, dan seterusnya. `require.resolve.paths("x")`
menampilkan daftar ini. Setelah folder ditemukan, Node membaca `package.json` (field `exports`, atau
`main` kalau tidak ada `exports`) untuk menentukan file yang dimuat. Secara default Node juga
mengubah path menjadi **realpath**, yaitu path asli setelah semua symlink diikuti. Inilah yang
membuat struktur pnpm bekerja: setelah masuk lewat symlink, pencarian berikutnya dimulai dari folder
asli di `.pnpm/express@4.21.2/node_modules/express`, sehingga naik satu folder langsung menemukan
saudara-saudaranya, yaitu dependensi express.

### 2. Hoisting dan duplikasi

npm menaruh setiap package setinggi mungkin di pohon. Kalau dua package butuh versi berbeda dari
package yang sama, hanya satu yang boleh menempati `node_modules/<nama>` teratas. Versi lain
diletakkan bersarang di bawah package yang membutuhkannya. Siapa yang menang posisi teratas
bergantung pada urutan instalasi, jadi menambah satu dependensi baru bisa mengubah versi yang
"kebetulan" ditemukan oleh phantom dependency. Versi bersarang juga bisa terduplikasi berkali-kali.

### 3. Store yang dialamati konten

pnpm menyimpan setiap file berdasarkan hash isinya di store global (`pnpm store path`). Saat
instalasi, file dari store di-hardlink ke `node_modules/.pnpm/<nama>@<versi>/node_modules/<nama>`.
Hardlink berarti satu isi file di disk dengan beberapa nama, jadi tidak memakan ruang tambahan.
Konsekuensinya, mengedit file di `node_modules` (misalnya untuk debugging) ikut mengubah file di
store dan di semua proyek lain yang memakainya. Gunakan `pnpm patch` untuk perubahan yang disengaja.

### 4. Lockfile

Lockfile mencatat hasil resolusi: versi persis setiap package, URL atau integrity hash-nya, dan
susunan dependensinya. `package-lock.json` npm mencatat posisi setiap package di pohon folder
(`"node_modules/express"`). `pnpm-lock.yaml` mencatat graf dependensi, dan susunan folder diturunkan
dari graf itu. Keduanya menyimpan hash `sha512` yang sama untuk tarball yang sama, sehingga isi
package yang terpasang bisa diverifikasi. `--frozen-lockfile` (pnpm) atau `npm ci` menolak
instalasi kalau lockfile tidak cocok dengan `package.json`, dan itu yang seharusnya dipakai di CI.

## Eksperimen

Dua folder dengan `package.json` yang sama, `{"dependencies": {"express": "4.21.2"}}`, dipasang
dengan npm 10.9 dan pnpm 10.28 di Node 22 (`--ignore-scripts`, cache terpisah). `app.js` mencoba
`require("debug")`, yang **tidak** dideklarasikan.

```js
try { require("debug"); console.log("require(debug): OK (phantom)"); }
catch (e) { console.log("require(debug):", e.code); }
console.log("resolve express ->", path.relative(process.cwd(), require.resolve("express")));
```

### npm: datar, dan phantom dependency berhasil

```text
added 69 packages in 2s
require(debug): OK (phantom)
resolve express -> node_modules/express/index.js
top-level entries: 67
phantom debug version: 2.6.9
```

67 dari 69 package diletakkan langsung di `node_modules`. `require("debug")` berhasil dan
memberikan versi 2.6.9, versi yang dibutuhkan express, bukan versi yang dipilih aplikasi.

### pnpm: hanya dependensi langsung yang terlihat

```text
Done in 863ms using pnpm v10.28.0
require(debug): MODULE_NOT_FOUND
resolve express -> node_modules/.pnpm/express@4.21.2/node_modules/express/index.js
top-level: .modules.yaml .pnpm .pnpm-workspace-state-v1.json express
express sees: 32 entries, debug -> ../../debug@2.6.9/node_modules/debug
```

Di tingkat atas hanya ada `express`, berupa symlink. Express sendiri melihat 32 entri (dirinya dan
dependensinya), termasuk `debug` yang juga berupa symlink. Phantom dependency gagal saat itu juga,
di mesin developer, bukan di production.

### Menambah `debug@4.3.4` secara langsung

```text
npm:
node_modules/debug/package.json -> 4.3.4
node_modules/body-parser/node_modules/debug/package.json -> 2.6.9
node_modules/express/node_modules/debug/package.json -> 2.6.9
node_modules/finalhandler/node_modules/debug/package.json -> 2.6.9
node_modules/send/node_modules/debug/package.json -> 2.6.9

pnpm:
node_modules/.pnpm/debug@2.6.9
node_modules/.pnpm/debug@4.3.4
```

Di npm, versi 4.3.4 mengambil posisi teratas, dan versi 2.6.9 yang tadinya satu salinan kini
diduplikasi **empat kali** di bawah setiap package yang membutuhkannya. Di pnpm, setiap versi ada
tepat satu kali.

### Store dan hardlink

```text
express/index.js: 2 hardlinks          ← store + proyek pertama
pnpm install --offline --frozen-lockfile (proyek kedua): Done in 325ms
express/index.js: 3 hardlinks          ← store + dua proyek
store: 5.9M
```

Proyek kedua terpasang dalam 0,3 detik tanpa jaringan, karena semua isi sudah ada di store.
Jumlah hardlink naik dari 2 ke 3: file yang sama di disk sekarang punya tiga nama.

### Lockfile mencatat hash yang sama

```text
package-lock.json:  "node_modules/express": { "version": "4.21.2", "integrity": "sha512-28HqgMZA..." }
pnpm-lock.yaml:     express@4.21.2: resolution: {integrity: sha512-28HqgMZA...}
```

## Implikasi praktis

- **Deklarasikan setiap package yang di-`import`.** Kode yang bergantung pada phantom dependency bisa
  rusak hanya karena dependensi lain diperbarui. Aturan ESLint `import/no-extraneous-dependencies`
  membantu menangkapnya di npm.
- **pnpm membuat kesalahan itu terlihat lebih awal.** Kalau sebuah tool pihak ketiga gagal karena
  struktur isolasi, perbaiki dengan menambahkan dependensinya, atau gunakan `publicHoistPattern`
  secukupnya, jangan langsung `shamefully-hoist`.
- **Jangan mengedit file di `node_modules` pnpm** untuk eksperimen panjang. Hardlink membuat
  perubahan bocor ke store. Pakai `pnpm patch`.
- **Selalu commit lockfile dan pakai `--frozen-lockfile` atau `npm ci` di CI.** Repo ini melakukannya
  di workflow CI-nya.
- **Duplikasi versi di `node_modules` juga berarti duplikasi di bundle** kalau package-nya dipakai di
  browser. Periksa dengan `pnpm why <nama>` atau `npm ls <nama>`.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Jawaban diuji dengan Node 22 dan pnpm 10 di folder
sementara.

1. File `/app/src/index.js` memanggil `require("debug")`. Folder mana saja yang dicoba Node, dan
   dengan urutan apa? Bagaimana cara melihat daftar itu tanpa menebak?
2. Di proyek npm yang hanya mendeklarasikan `express`, kode aplikasi memanggil `require("debug")`
   dan berhasil. Kenapa berhasil, versi berapa yang didapat, dan apa yang terjadi kalau proyek yang
   sama dipasang dengan pnpm?
3. Package `pkg` punya `"exports": { ".": "./index.js" }` dan file `lib/internal.js`. Apa yang
   terjadi pada `require("pkg/lib/internal.js")`?
4. Dua proyek berbeda sama-sama memasang `ms@2.1.3` dengan pnpm. Kamu mengedit
   `node_modules/ms/index.js` di proyek pertama untuk debugging. Apa efeknya pada proyek kedua?
5. Seseorang mengubah `"ms": "2.1.3"` menjadi `"ms": "^2.0.0"` di `package.json` tanpa
   memperbarui lockfile, lalu CI menjalankan `pnpm install --frozen-lockfile`. Apa yang terjadi, dan
   kenapa itu perilaku yang diinginkan?

::: details Jawaban
1. **Mulai dari folder file itu, lalu naik satu per satu:** `/app/src/node_modules`,
   `/app/node_modules`, `/node_modules`. Jalankan `require.resolve.paths("debug")` dari file itu.
   Diuji: daftar dari `src/index.js` dimulai dengan `.../app/src/node_modules`, lalu
   `.../app/node_modules`, dan seterusnya sampai root.
2. **Karena npm meng-hoist dependensi express ke `node_modules` teratas.** Aplikasi mendapat
   `debug@2.6.9`, versi milik express (lihat Eksperimen). Dengan pnpm, hanya `express` yang ada di
   tingkat atas, jadi `require("debug")` gagal dengan `MODULE_NOT_FOUND`. Perbaikannya:
   deklarasikan `debug` di `package.json`. Tanpa itu, kode bisa rusak diam-diam saat express
   berganti versi dependensi.
3. **Gagal dengan `ERR_PACKAGE_PATH_NOT_EXPORTED`**, walaupun filenya ada di disk. Begitu package
   memakai `exports`, hanya path yang tercantum di sana yang boleh di-import. `require("pkg")`
   tetap berhasil (`"pkg main"`). Ini cara penulis library menyembunyikan file internal.
4. **Proyek kedua ikut berubah, begitu juga store.** Diuji: `index.js` di kedua proyek punya inode
   yang sama (`608820`) dengan 4 hardlink (store, repo, dan dua proyek), jadi semuanya adalah satu
   file yang sama di disk. Untuk perubahan yang disengaja, pakai `pnpm patch`, dan kembalikan editan
   debugging setelah selesai.
5. **Instalasi ditolak** dengan `ERR_PNPM_OUTDATED_LOCKFILE: Cannot install with "frozen-lockfile"
   because pnpm-lock.yaml is not up to date`, disertai keterangan bahwa specifier di lockfile tidak
   cocok dengan `package.json`. CI sengaja gagal supaya yang terpasang di CI sama persis dengan yang
   dites developer. Di lingkungan CI, pnpm mengaktifkan `frozen-lockfile` secara default.
:::

## Sumber primer

- [Node.js: Modules, loading from `node_modules` folders](https://nodejs.org/api/modules.html#loading-from-node_modules-folders)
  dan [`--preserve-symlinks`](https://nodejs.org/api/cli.html#--preserve-symlinks)
- [Node.js: Packages, `exports`](https://nodejs.org/api/packages.html#package-entry-points)
- [pnpm: Symlinked `node_modules` structure](https://pnpm.io/symlinked-node-modules-structure) dan
  [Motivation](https://pnpm.io/motivation)
- [npm docs: `npm install` algorithm](https://docs.npmjs.com/cli/commands/npm-install#algorithm) dan
  [`package-lock.json`](https://docs.npmjs.com/cli/configuring-npm/package-lock-json)
- [pnpm: `.npmrc` hoisting settings](https://pnpm.io/npmrc#dependency-hoisting-settings)
