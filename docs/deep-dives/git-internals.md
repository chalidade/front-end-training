# Deep Dive: Git dari Dalam, Objek, Ref, Index, dan Packfile

> Terkait: [05 Git & Version Control](../roadmap/05-git-vcs.md). Deep dive lain:
> [Module bundler dari nol](module-bundler.md) (graph dan content hash juga muncul di sana)

## Pertanyaan pembuka

Kenapa mengubah satu huruf di commit pertama membuat hash **semua** commit sesudahnya berubah?
Kenapa commit yang "hilang" setelah `reset --hard` masih bisa diselamatkan? Kalau Git menyimpan
snapshot utuh setiap commit, kenapa repo dengan ribuan commit tetap kecil? Dan kalau Git tidak
pernah mencatat rename, bagaimana `git log` tahu `util.js` berganti nama menjadi `helpers.js`?

Semua pertanyaan itu terjawab dari satu ide: Git adalah **database key-value yang kuncinya adalah
hash dari isinya**, ditambah beberapa file teks kecil yang menunjuk ke kunci tertentu.

## Model mental

Ada tiga lapisan:

1. **Object database** (`.git/objects`): isi yang tidak pernah berubah. Empat jenis objek:
   - **blob**: isi file, tanpa nama file dan tanpa permission.
   - **tree**: satu direktori, berisi daftar `(mode, jenis, hash, nama)`.
   - **commit**: hash satu tree (snapshot root), hash parent, author, committer, dan pesan.
   - **tag** (annotated): penunjuk bernama ke objek lain, dengan pesan dan tanda tangan opsional.
2. **Ref** (`.git/refs`, `.git/HEAD`): file teks kecil yang berisi hash atau nama ref lain.
   Branch hanyalah file berisi 40 karakter heksadesimal. `HEAD` biasanya berisi
   `ref: refs/heads/main`.
3. **Index** (`.git/index`): staging area, yaitu draf tree untuk commit berikutnya, disimpan dalam
   satu file biner.

Kunci setiap objek adalah SHA-1 dari `"<jenis> <ukuran>\0<isi>"`. Karena kunci ditentukan oleh isi,
objek **tidak bisa diubah**: isi yang berbeda pasti punya kunci berbeda. Perintah "mengubah"
history seperti `rebase` dan `commit --amend` sebenarnya membuat objek baru dan memindahkan ref.

```text
  refs/heads/main ──► commit C3 ──parent──► commit C2 ──parent──► commit C1
                        │                     │                     │
                       tree                  tree                  tree
                      ╱    ╲                ╱    ╲                   │
                   blob    tree(src)     blob    tree(src)          blob
                     ▲                     ▲
                     └── objek yang isinya sama dipakai bersama, tidak disalin ──┘
```

## Mekanisme detail

### 1. Content-addressable storage

`git hash-object` menghitung kunci sebuah file tanpa Git sekalipun: header `blob <ukuran>\0`
digabung dengan isi file, lalu di-SHA-1. Objek disimpan terkompresi zlib di
`.git/objects/<2 karakter pertama>/<38 sisanya>`. Pemecahan direktori ini hanya supaya satu folder
tidak berisi ratusan ribu file.

Konsekuensinya: dua file dengan isi identik (di folder mana pun, di commit mana pun) disimpan
**sekali**. Tree yang tidak berubah antar-commit juga dipakai ulang, jadi commit baru hanya
menambah objek untuk bagian yang benar-benar berubah, plus tree di jalur menuju bagian itu.

Git juga mendukung format objek SHA-256 (`git init --object-format=sha256`). Konsepnya sama, hanya
panjang hash-nya 64 karakter, dan repo SHA-1 serta SHA-256 belum bisa saling bertukar objek
secara langsung.

### 2. Commit adalah snapshot, bukan diff

Commit menunjuk ke tree root, bukan ke daftar perubahan. Diff yang kamu lihat di `git show`
**dihitung saat itu juga** dengan membandingkan tree commit dengan tree parent-nya. Inilah kenapa
`checkout` ke commit mana pun cepat: Git tidak perlu memutar ulang ribuan patch, cukup membaca satu
tree.

### 3. Hash commit mencakup seluruh history

Commit berisi hash parent-nya, dan hash commit dihitung dari seluruh isinya. Jadi mengubah commit
pertama mengubah hash-nya, sehingga isi commit kedua (yang mencatat hash parent) ikut berubah,
dan seterusnya sampai ujung branch. History Git adalah **Merkle DAG**: hash ujung branch
memverifikasi seluruh isi dan urutan di bawahnya.

Ini alasan teknis aturan "jangan rebase branch yang sudah di-push dan dipakai bersama". Rebase
tidak memindahkan commit, tapi membuat commit baru dengan hash baru. Orang lain yang masih memegang
commit lama akan melihat dua history yang tidak berhubungan.

### 4. Ref, HEAD, dan reflog

Branch adalah file berisi hash (atau satu baris di `.git/packed-refs` setelah `git gc` mengemas
ref yang jarang berubah). Membuat branch berarti menulis 41 byte; pindah branch berarti
mengubah isi `HEAD` lalu memperbarui working tree. **Detached HEAD** berarti `HEAD` berisi hash
langsung, bukan `ref: refs/heads/...`.

Setiap kali sebuah ref berpindah, Git mencatatnya di `.git/logs/` (**reflog**): hash lama, hash
baru, dan alasannya. `reset --hard` hanya memindahkan ref; commit lamanya tetap ada di object
database sampai di-garbage-collect. Secara default, entri reflog yang masih bisa dijangkau dari ujung branch
disimpan 90 hari, dan yang sudah tidak terjangkau 30 hari (`gc.reflogExpire`,
`gc.reflogExpireUnreachable`).

### 5. Index adalah draf tree berikutnya

`git add` melakukan dua hal: menulis blob ke object database (saat itu juga, bukan saat commit) dan
mencatat `(mode, hash, path)` di `.git/index`. `git commit` lalu membangun objek tree dari index,
membuat objek commit, dan memindahkan ref. Index juga menyimpan metadata file (mtime, ukuran,
inode) supaya `git status` tidak perlu meng-hash ulang setiap file: hanya file yang metadata-nya
berubah yang diperiksa isinya.

### 6. Packfile dan delta compression

Objek baru disimpan sebagai **loose object**: satu file per objek, terkompresi tapi utuh. Saat
`git gc` (otomatis atau manual) atau saat `push`/`fetch`, Git mengemas objek ke **packfile**. Di
dalam pack, objek yang mirip disimpan sebagai **delta** terhadap objek lain. Heuristiknya
mengelompokkan objek berdasarkan jenis, nama file, dan ukuran, lalu biasanya menyimpan versi yang
lebih baru secara utuh dan versi lama sebagai delta. Alasannya, versi baru lebih sering dibaca.

Jadi "Git menyimpan snapshot" benar di tingkat model, dan "Git menyimpan diff" benar di tingkat
penyimpanan fisik. Keduanya tidak bertentangan: delta di pack adalah detail kompresi, bukan bagian
dari model data.

### 7. Rename tidak dicatat, tapi dideteksi

Tree hanya berisi nama dan hash. Tidak ada objek "rename". Saat `git log`, `git diff`, atau `merge`
membutuhkannya, Git membandingkan file yang hilang dengan file yang muncul, dan menganggapnya
rename kalau isinya cukup mirip (default 50%, atur dengan `-M<n>%`). Akibatnya, rename yang
sekaligus menulis ulang hampir seluruh isi file akan terlihat sebagai hapus-lalu-tambah.

### 8. Merge tiga arah

Untuk menggabungkan dua branch, strategi default `ort` mencari **merge base** (leluhur bersama
terbaik) lalu membandingkan tiga versi: base, sisi kita, dan sisi mereka. Bagian yang hanya diubah
satu sisi diambil otomatis. Bagian yang diubah kedua sisi secara berbeda menjadi conflict. Inilah
kenapa merge base yang baik penting: tanpa base, Git tidak bisa membedakan "kamu menambah baris
ini" dari "mereka menghapus baris ini".

## Eksperimen

Semua output di bawah adalah hasil asli dari Git 2.43 di Linux. Konfigurasi global dimatikan
(`GIT_CONFIG_GLOBAL=/dev/null`), dan author serta tanggal commit dipatok supaya hash-nya bisa
direproduksi. Kalau kamu menjalankan perintah yang sama dengan nama, email, dan
`GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE` yang sama, hash commit-nya akan sama persis.

**1. Hash blob bisa dihitung tanpa Git.**

```bash
git init -q -b main demo && cd demo
find .git -type f -not -path '*/hooks/*' | sort
printf 'halo\n' > a.txt
git hash-object a.txt
printf 'blob 5\0halo\n' | sha1sum
```

```text
.git/HEAD
.git/config
.git/description
.git/info/exclude
1185b465e5d77cbaf348effaf07b801e63998d17
1185b465e5d77cbaf348effaf07b801e63998d17  -
```

Repo kosong hanya berisi beberapa file teks. Hash dari `git hash-object` sama persis dengan SHA-1
dari `blob 5\0halo\n`.

**2. `add` menulis blob, `commit` menulis tree dan commit.**

```bash
git add a.txt
find .git -type f -not -path '*/hooks/*' | sort
git ls-files --stage
git commit -q -m "pertama"
find .git/objects -type f | sort
cat .git/HEAD; cat .git/refs/heads/main
git cat-file -p HEAD; git cat-file -p 'HEAD^{tree}'
```

```text
.git/HEAD
.git/config
.git/description
.git/index
.git/info/exclude
.git/objects/11/85b465e5d77cbaf348effaf07b801e63998d17
100644 1185b465e5d77cbaf348effaf07b801e63998d17 0	a.txt
-- setelah commit
.git/objects/11/85b465e5d77cbaf348effaf07b801e63998d17
.git/objects/25/1e10c9f5a2c2a1f8d4850d1da51d7883f3c74e
.git/objects/e7/ac31d3ca82b43d2da0db6361fdcd02020b4b1d
ref: refs/heads/main
e7ac31d3ca82b43d2da0db6361fdcd02020b4b1d
-- cat-file
tree 251e10c9f5a2c2a1f8d4850d1da51d7883f3c74e
author Budi <budi@example.com> 1796778000 +0700
committer Budi <budi@example.com> 1796778000 +0700

pertama
--
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	a.txt
```

Blob sudah ada di object database sebelum commit, dan `.git/index` muncul. Setelah commit, ada dua
objek baru (tree dan commit). Branch `main` hanyalah file berisi hash commit itu, dan `HEAD` menunjuk
ke branch tersebut. Isi commit adalah teks biasa: satu baris tree, author, committer, dan pesan.
Commit pertama tidak punya baris `parent`.

**3. Isi yang sama disimpan sekali.**

```bash
mkdir src; printf 'x\n' > src/b.txt; printf 'halo\n' > salinan.txt
git add .; git commit -q -m "kedua"
git cat-file -p 'HEAD^{tree}'
git count-objects
```

```text
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	a.txt
100644 blob 1185b465e5d77cbaf348effaf07b801e63998d17	salinan.txt
040000 tree add4794d9c94872b96c1697c056fb82ae0d72880	src
7 objects, 28 kilobytes
```

`a.txt` dan `salinan.txt` menunjuk ke **blob yang sama**. Total hanya 7 objek: 2 blob (`halo` dan
`x`), 3 tree (root pertama, root kedua, `src`), dan 2 commit.

**4. Mengubah commit pertama mengubah semua hash sesudahnya.**

Tiga commit lagi ditambahkan, lalu isi `a.txt` di commit **pertama** diganti dan commit lainnya
di-rebase di atasnya.

```bash
for i in 3 4 5; do printf "baris $i\n" >> src/b.txt; git commit -qam "ke-$i"; done
git log --format='%h %s'
ROOT=$(git rev-list --max-parents=0 HEAD)
git checkout -q -b fix $ROOT; printf 'halo!\n' > a.txt; git commit -q --amend -am "pertama"
git rebase -q --onto fix $ROOT main; git branch -q -D fix
git log --format='%h %s'
```

```text
e5afbcb ke-5
b5dacc5 ke-4
70a46ab ke-3
cf5f7a2 kedua
e7ac31d pertama
-- setelah mengubah a.txt di commit pertama
2efbb16 ke-5
2db8464 ke-4
50c6f5f ke-3
2e1cd38 kedua
4f9ddc8 pertama
```

Pesan, author, dan tanggalnya sama persis, tapi kelima hash berubah. Commit `ke-5` sendiri tidak
menyentuh `a.txt`; hash-nya berubah hanya karena rantai parent di bawahnya berubah.

**5. `reset --hard` tidak menghapus apa pun.**

```bash
git reset -q --hard HEAD~3
git log --format='%h %s'
git reflog --format='%h %gs' | head -4
git reset -q --hard 'HEAD@{1}'
git log --oneline -1
```

```text
2e1cd38 kedua
4f9ddc8 pertama
2e1cd38 reset: moving to HEAD~3
2efbb16 rebase (finish): returning to refs/heads/main
2efbb16 rebase (pick): ke-5
2db8464 rebase (pick): ke-4
2efbb16 ke-5
```

Tiga commit terlihat "hilang", tapi reflog masih mencatat posisi `main` sebelumnya (`HEAD@{1}`).
Satu `reset` lagi mengembalikan semuanya.

**6. Snapshot di model, delta di disk.**

Satu file 2.000 baris (sekitar 32 KB), di-commit 50 kali, dan setiap commit hanya mengubah satu baris.

```bash
seq 1 2000 | sed 's/^/baris nomor /' > besar.txt; git add .; git commit -q -m v1
for i in $(seq 2 50); do sed -i "${i}s/\$/ diubah/" besar.txt; git commit -qam "v$i"; done
git count-objects -v | grep -E '^(count|size):'
git gc -q
git count-objects -v | grep -E '^(count|size-pack|in-pack):'
git verify-pack -v .git/objects/pack/*.idx   # diringkas dengan awk
```

```text
count: 150 size: 800
count: 0 in-pack: 150 size-pack: 25
blob utuh: 2  blob delta: 48
utuh   54321ea4d9ecb1655479412c82d855872c1726ea size 33236 di-pack 4782
delta  0f1ede20c3161b14a8ee277376dd1e27dbfe1ab8 size 14 di-pack 25 depth 1
delta  8440cafd809b0fe8ae6731cc121c2777ee40ba79 size 30 di-pack 41 depth 2
```

Sebelum `gc`: 150 loose object (50 blob, 50 tree, 50 commit) memakan 800 KiB di disk. Setiap
versi file disimpan utuh (terkompresi), dan setiap objek kecil tetap memakan minimal satu blok
filesystem. Sesudah `gc`: satu pack 25 KB. Dari 50 blob, hanya 2 yang disimpan
utuh, dan **yang utuh adalah versi terbaru** (`54321ea…` = `HEAD:besar.txt`). Versi lama disimpan
sebagai delta berukuran puluhan byte.

**7. Rename dideteksi dari kemiripan isi.**

```bash
seq 1 40 | sed 's/^/fungsi /' > util.js; git add .; git commit -q -m awal
git mv util.js helpers.js; printf 'tambahan\n' >> helpers.js; git commit -qam "rename + ubah sedikit"
git show --stat -M --format='%s' HEAD
git mv helpers.js lib.js; seq 1 40 | sed 's/^/kode baru /' > lib.js; git commit -qam "rename + tulis ulang"
git show --stat -M --format='%s' HEAD
```

```text
rename + ubah sedikit

 util.js => helpers.js | 1 +
 1 file changed, 1 insertion(+)
rename + tulis ulang

 helpers.js | 41 -----------------------------------------
 lib.js     | 40 ++++++++++++++++++++++++++++++++++++++++
 2 files changed, 40 insertions(+), 41 deletions(-)
```

Keduanya dibuat dengan `git mv` yang sama, tapi hanya yang pertama terlihat sebagai rename. `git mv`
tidak mencatat apa pun selain "hapus nama lama, tambah nama baru". Rename dihitung ulang setiap kali
dari kemiripan isi.

## Implikasi praktis

- **Pisahkan rename dan perubahan besar ke commit berbeda.** Dengan begitu `git log --follow`,
  `blame`, dan merge tetap bisa mengikuti file itu.
- **Jangan rebase atau force-push branch yang dipakai bersama.** Kalau terpaksa, pakai
  `--force-with-lease` supaya tidak menimpa commit orang lain tanpa sadar.
- **Commit yang "hilang" hampir selalu bisa diselamatkan** lewat `git reflog`, selama belum
  di-garbage-collect. Jangan buru-buru menjalankan `git gc --prune=now` saat panik.
- **File besar yang sering berubah (video, dataset, build output) merusak kompresi delta.** Simpan
  di luar Git atau pakai Git LFS, dan masukkan build output ke `.gitignore`.
- **Data rahasia yang pernah di-commit tetap ada di history**, walaupun file-nya dihapus di commit
  berikutnya. Rotasi secret-nya dulu, baru bersihkan history.
- **Pahami `HEAD~` dan `HEAD@{}`**: `~` berjalan lewat parent di graph commit, `@{}` berjalan lewat
  riwayat posisi ref (reflog).

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Semua jawaban diuji di repo kosong baru dengan
`git count-objects -v`, `git ls-tree`, dan `git reflog`.

1. Di repo kosong, kamu membuat `a/x.txt` dan `b/y.txt` yang isinya sama-sama `halo` (diakhiri
   newline), lalu menjalankan `git add .`. Berapa objek yang ada di `.git/objects` sebelum commit?
   Berapa setelah `git commit`, dan objek apa saja?
2. Tanpa menjalankan Git, bagaimana cara menghitung hash blob untuk isi `halo\n`?
3. Setelah `git commit --amend -m "pesan baru"`, apa yang terjadi pada commit lama? Apakah masih
   bisa diambil kembali?
4. Kamu menjalankan `git add f.txt` saat isinya `v1`, lalu mengubah file menjadi `v2`, lalu
   `git commit` tanpa `add` lagi. Isi apa yang masuk ke commit, dan apa kata `git status` setelahnya?
5. File 50 baris di-`git mv` tanpa perubahan isi, lalu di commit lain di-`git mv` lagi sekaligus
   ditulis ulang seluruh isinya. Bagaimana `git show -M` menampilkan kedua commit itu?

::: details Jawaban
1. **Satu objek sebelum commit, lima setelahnya.** `git add` langsung menulis blob, dan karena
   isinya identik, kedua file memakai **satu** blob yang sama
   (`1185b465e5d77cbaf348effaf07b801e63998d17`). Commit menambah tiga tree (root, `a`, `b`) dan
   satu objek commit, jadi totalnya 5.
2. **SHA-1 dari `"blob <ukuran>\0<isi>"`.** Untuk `halo\n` ukurannya 5 byte, jadi yang di-hash
   adalah `blob 5\0halo\n`. Diuji dengan Python `hashlib.sha1`: hasilnya sama persis dengan
   `git hash-object`, yaitu `1185b465…`.
3. **Commit lama tetap ada.** `--amend` membuat commit baru dengan hash baru lalu memindahkan
   branch. `git cat-file -t <hash lama>` masih menjawab `commit`, dan `git reflog` mencatat keduanya
   (`HEAD@{1}: commit (initial)` dan `HEAD@{0}: commit (amend)`). Commit lama bisa diambil dengan
   `git reset --hard HEAD@{1}` sampai entri reflog-nya kedaluwarsa dan `gc` membersihkannya.
4. **`v1` yang masuk ke commit.** Commit dibangun dari index, dan index mencatat blob `v1` saat
   `git add`. Working tree tetap `v2`, jadi `git status --short` menampilkan ` M f.txt`. Pakai
   `git commit -a` atau `git add` lagi kalau ingin versi terbaru.
5. **Commit pertama terlihat sebagai rename** (`big.txt => renamed.txt`, 0 baris berubah). Commit
   kedua terlihat sebagai **hapus lalu tambah** (`D renamed.txt`, `A again.txt`), karena isinya tidak
   lagi cukup mirip (default 50%). Git tidak pernah mencatat rename, ia hanya menebak dari kemiripan
   isi. Pisahkan rename dan perubahan besar ke commit berbeda supaya history-nya mudah dilacak.
:::

## Sumber primer

- [Pro Git, bab 10: Git Internals](https://git-scm.com/book/en/v2/Git-Internals-Plumbing-and-Porcelain)
- [Git docs: `gitformat-pack`](https://git-scm.com/docs/gitformat-pack) dan
  [`gitformat-index`](https://git-scm.com/docs/gitformat-index)
- [Git docs: `git-gc`](https://git-scm.com/docs/git-gc) (konfigurasi `gc.reflogExpire`) dan
  [`git-reflog`](https://git-scm.com/docs/git-reflog)
- [Git docs: `git-diff` opsi `-M`](https://git-scm.com/docs/git-diff#Documentation/git-diff.txt--Mltngt)
  (deteksi rename)
- [Git docs: merge strategies (`ort`)](https://git-scm.com/docs/merge-strategies)
- [Git docs: hash function transition (SHA-256)](https://git-scm.com/docs/hash-function-transition)
- [Write yourself a Git](https://wyag.thb.lt/): membangun ulang Git sederhana dalam Python
