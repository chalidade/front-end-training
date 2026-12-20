# Deep Dive: Storage di Browser, Kuota, Eviction, dan Biaya yang Tidak Terlihat

> Terkait: [17 Browser APIs & PWA](../roadmap/17-browser-apis.md), [16 Performance](../roadmap/16-performance.md).
> Deep dive lain: [HTTP Caching](http-caching.md), [Event Loop](event-loop.md)

## Pertanyaan pembuka

Berapa banyak data yang bisa disimpan di `localStorage`? "5 MB" adalah jawaban yang sering
terdengar, tapi 5 MB apa: byte atau karakter? IndexedDB disebut asynchronous, jadi apakah menyimpan
50 MB tidak mengganggu UI sama sekali? Kalau `navigator.storage.estimate()` bilang kuotanya
gigabyte, apakah data di sana aman selamanya? Dan siapa yang memutuskan data aplikasi offline
dihapus?

## Model mental

**Semua storage milik satu origin berbagi satu "bucket" yang dikelola browser.** IndexedDB, Cache
API, dan Origin Private File System dihitung bersama dalam satu kuota. `localStorage` dan
`sessionStorage` punya batas sendiri yang jauh lebih kecil. Bucket ini secara default bersifat
**best-effort**: browser boleh menghapusnya saat ruang disk menipis, dan penghapusan terjadi untuk
**seluruh origin sekaligus**, bukan per database.

```text
  origin https://app.example
  ┌──────────────────────────── bucket (best-effort | persistent) ───────────────────────────┐
  │  IndexedDB      Cache API      OPFS           ← satu kuota bersama, async               │
  └───────────────────────────────────────────────────────────────────────────────────────────┘
  localStorage (≈5 juta code unit UTF-16, sinkron)    cookies (≈4 KB per cookie, ikut setiap request)
```

Tiga hal yang sering keliru:

1. **Batas `localStorage` dihitung dalam code unit UTF-16, bukan byte.** Teks dengan emoji
   menghabiskan batas dua kali lebih cepat.
2. **"Async" di IndexedDB hanya berlaku untuk bagian disk.** Nilai yang disimpan disalin dulu
   lewat structured clone secara sinkron di thread yang memanggil `put()`.
3. **Kuota besar bukan jaminan.** Tanpa `navigator.storage.persist()` yang dikabulkan, data tetap
   bisa dihapus browser saat disk penuh, atau oleh kebijakan privasi browser tertentu.

## Mekanisme detail

### 1. `localStorage`: kecil, sinkron, dan memblokir

`localStorage` menyimpan pasangan string. Spesifikasi HTML menyarankan batas per origin, dan semua
browser utama memakai sekitar 5 juta code unit UTF-16 (kunci dan nilai). Setiap `setItem` dan
`getItem` berjalan sinkron di main thread. Untuk data kecil (preferensi tema, token UI) ini tidak
masalah. Untuk data besar, setiap baca dan tulis menahan event loop, dan `JSON.stringify` atau
`JSON.parse` di sekitarnya menambah biaya lagi. Kalau batas terlewati, `setItem` melempar
`QuotaExceededError`. Di mode privat atau iframe sandbox, mengakses `localStorage` bahkan bisa
melempar error sejak awal.

### 2. IndexedDB: async untuk disk, sinkron untuk structured clone

Saat memanggil `store.put(value)`, browser langsung membuat salinan `value` dengan algoritma
structured clone. Salinan ini dibuat **di dalam pemanggilan `put()`**, karena setelah fungsi
kembali, kode boleh mengubah objek aslinya. Baru setelah itu penulisan ke disk berjalan di thread
lain dan hasilnya dilaporkan lewat event. Artinya, menyimpan objek besar atau ratusan ribu objek
kecil tetap memblokir main thread selama proses cloning. Jalan keluarnya adalah memecah data
menjadi beberapa transaksi, atau menulis dari Web Worker (IndexedDB tersedia di worker).

### 3. Kuota dan `estimate()`

`navigator.storage.estimate()` mengembalikan `quota` dan `usage` untuk origin. Besarnya kuota
bergantung pada browser dan ruang disk. Menurut dokumentasinya, Chromium mengizinkan satu origin
memakai hingga sekitar 60% dari total ukuran disk, sedangkan browser lain memakai aturan berbeda. Angka `usage` adalah ukuran di disk
menurut browser, bukan jumlah byte yang ditulis aplikasi. Chromium mengompresi nilai IndexedDB,
jadi data yang mudah dikompresi terlihat jauh lebih kecil. Spesifikasi juga mengizinkan browser
membulatkan atau menambah noise pada angka ini supaya tidak bisa dipakai untuk fingerprinting.

### 4. Eviction: best-effort vs persistent

Bucket best-effort bisa dihapus tanpa bertanya saat perangkat kekurangan ruang. Browser biasanya
memilih origin yang paling lama tidak dipakai (LRU). Bucket persistent hanya dihapus kalau pengguna
sendiri yang menghapusnya. `navigator.storage.persist()` meminta status persistent. Firefox
menampilkan prompt izin, sedangkan Chromium memutuskan sendiri berdasarkan sinyal seperti bookmark,
aplikasi terinstal, atau izin notifikasi, tanpa prompt. Safari punya aturan tambahan: storage yang
ditulis lewat script dari situs yang tidak dikunjungi pengguna selama tujuh hari (tanpa interaksi)
dapat dihapus, kecuali untuk aplikasi web yang ditambahkan ke Home Screen.

### 5. Kapan memakai apa

| Kebutuhan | Pilihan | Alasan |
| --- | --- | --- |
| Preferensi kecil yang dibaca saat render pertama | `localStorage` | Sinkron, tersedia sebelum hydration |
| Data aplikasi terstruktur, offline | IndexedDB | Async, berindeks, kuota besar |
| Respons HTTP untuk offline | Cache API | Menyimpan pasangan `Request`/`Response` utuh |
| File besar, akses acak, SQLite | OPFS | Akses byte, sync handle di worker |
| Identitas sesi | Cookie `HttpOnly` | Tidak terbaca JavaScript, ikut request |

## Eksperimen

Semua pengukuran di Chromium 158 headless lewat Playwright, pada halaman
`http://localhost:4102`. Ada dua konteks: `newContext()` (tanpa profil di disk) dan
`launchPersistentContext()` (profil di disk). Hasil keduanya sama, kecuali angka `usage`
IndexedDB yang dibahas di bawah.

### Batas `localStorage`

Batas dicari dengan binary search: `setItem("k", ch.repeat(n))` sampai melempar error.

```text
localStorage 'a' (1 unit): max ~5.00 M repetitions
localStorage '😀' (2 UTF-16 units): max ~2.50 M repetitions
error: QuotaExceededError code=22
localStorage 4M chars: setItem=9.9ms getItem=0.2ms (blocking main thread)
```

Batasnya 5 juta code unit, bukan 5 MB. Satu emoji memakai dua code unit, jadi kapasitasnya tinggal
separuh. Menulis 4 juta karakter memblokir main thread sekitar 10 ms, belum termasuk
`JSON.stringify`.

### Biaya sinkron IndexedDB

`put()` diukur dua kali: durasi pemanggilan `put()` itu sendiri (sinkron) dan total sampai
transaksi selesai.

```js
const tx = db.transaction("s", "readwrite");
const t0 = performance.now();
tx.objectStore("s").put(value, key); // structured clone terjadi di sini
const putCall = performance.now() - t0;
await new Promise((res) => (tx.oncomplete = res));
```

```text
IDB 50MB zeros: put() call itself 62ms, total 68ms
IDB 50MB random: put() call itself 67ms, total 182ms
IDB 300k small objects: put() call itself 122ms, total 129ms
```

Pemanggilan `put()` saja sudah memblokir 62 sampai 122 ms. Itu melewati batas 50 ms untuk long task
dan cukup untuk membuat INP buruk kalau terjadi setelah interaksi. Untuk 300 ribu objek kecil,
hampir seluruh biaya ada di cloning, bukan di disk. Bagian asynchronous (selisih total dan
pemanggilan `put()`) baru terasa untuk data acak yang tidak bisa dikompresi.

### `usage` bukan jumlah byte yang ditulis

```text
IDB 50MB zeros:   usage now 2.3 MB
IDB 50MB random:  usage now 52.3 MB
after Cache API 20MB: usage=22.5 MB details={"caches":"20.0 MB","indexedDB":"2.5 MB"}
```

50 MB berisi nol hanya tercatat 2,3 MB karena Chromium mengompresi nilai IndexedDB. Data acak tidak
bisa dikompresi, jadi tercatat penuh. Cache API menyimpan respons apa adanya. Di konteks tanpa profil
di disk, `usage` IndexedDB bahkan hanya terbaca 0,1 MB setelah menulis 50 MB, jadi jangan pakai
konteks seperti itu untuk mengukur ukuran storage.

### Kuota dan persistensi

```text
estimate: quota=10240.0 MB usage=0.0 MB
persisted=false persist()=false
```

Kuota yang dilaporkan di lingkungan eksperimen adalah 10.240 MB untuk satu origin. `persist()`
ditolak tanpa prompt, karena origin ini tidak punya sinyal keterlibatan seperti bookmark atau
instalasi. Jadi walaupun kuotanya besar, semua data tadi tetap best-effort.

## Implikasi praktis

- **Pakai `localStorage` hanya untuk data kecil**, misalnya preferensi yang perlu dibaca saat
  render pertama. Selalu bungkus dengan `try/catch`. `useLocalStorage` di
  [`@chalidade/react-hooks`](../toolkit/react-hooks.md) melakukan ini untuk storage yang diblokir
  dan kuota penuh.
- **Hitung batas dalam karakter, bukan byte.** Konten berbahasa campuran atau ber-emoji cepat
  menghabiskan 5 juta code unit.
- **IndexedDB tidak otomatis bebas jank.** Pecah penulisan besar menjadi batch kecil, atau pindahkan
  ke Web Worker. Ukur durasi pemanggilan `put()`, bukan hanya waktu sampai `oncomplete`.
- **Anggap semua storage di browser sebagai cache.** Sinkronkan data penting ke server, dan pastikan
  aplikasi bisa pulih kalau bucket kosong saat dibuka.
- **Minta `persist()` setelah ada alasan jelas**, misalnya setelah pengguna mengaktifkan mode
  offline. Tampilkan hasil `persisted()` di pengaturan aplikasi supaya pengguna tahu.
- **Pantau `estimate()` untuk tren, bukan untuk angka pasti.** Nilainya sudah dikompresi, bisa
  dibulatkan, dan berbeda antar browser.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Latihan 1 sampai 4 bisa dicoba di console browser pada
halaman `http://localhost` mana pun.

1. Apakah `localStorage.setItem("k", "中".repeat(4_000_000))` berhasil? Dalam UTF-8, string itu
   berukuran 12 MB. Bagaimana dengan `"😀".repeat(3_000_000)`?
2. Kode menjalankan `localStorage.setItem("count", 42)`, lalu
   `localStorage.getItem("count") + 1`. Apa hasilnya, dan kenapa?
3. Dua tab membuka origin yang sama. Tab A menjalankan `localStorage.setItem("theme", "dark")` dan
   `sessionStorage.setItem("draft", "x")`. Kedua tab punya listener `storage`. Tab mana yang
   menerima event? Apa hasil `sessionStorage.getItem("draft")` di tab B?
4. Dalam satu transaksi IndexedDB, kode menjalankan
   `store.put({ name: "budi", greet() {} }, "fn")`, lalu `const obj = { qty: 1 }`,
   `store.put(obj, "o")`, dan `obj.qty = 99`. Apa yang terjadi pada `put()` pertama? Nilai `qty`
   berapa yang tersimpan untuk kunci `"o"`?
5. Aplikasi catatan offline menyimpan semua data di IndexedDB. Seorang pengguna Safari membukanya di
   tab biasa (bukan dari Home Screen), lalu tidak membukanya selama delapan hari. Apa risikonya, dan
   apa yang sebaiknya dilakukan aplikasi?

::: details Jawaban
1. **`"中"` berhasil, emoji tidak.** Batas dihitung dalam code unit UTF-16. `"中"` hanya satu code
   unit, jadi 4 juta karakter masih di bawah sekitar 5 juta, walaupun ukurannya 12 MB dalam UTF-8.
   Emoji memakai dua code unit, jadi 3 juta emoji butuh 6 juta unit dan `setItem` melempar
   `QuotaExceededError`. Eksperimen di atas mengukur batas emoji di sekitar 2,5 juta.
2. **Hasilnya `"421"`.** `localStorage` hanya menyimpan string, jadi `42` diubah menjadi `"42"`.
   Diuji di Chromium 158: `typeof localStorage.getItem("n")` adalah `"string"`. Penjumlahan string
   dengan angka menjadi penggabungan. Pakai `Number(...)` atau simpan JSON dan `JSON.parse` saat
   membaca.
3. **Hanya tab B yang menerima event**, berisi `theme:null->dark`. Event `storage` tidak dikirim ke
   tab yang melakukan perubahan, jadi tab A harus memperbarui UI-nya sendiri. `sessionStorage` di
   tab B mengembalikan `null`, karena `sessionStorage` terikat pada satu tab dan tidak memicu
   sinkronisasi antar tab.
4. **`put()` pertama langsung melempar `DataCloneError`**, secara sinkron di dalam pemanggilan,
   bukan lewat event `error`. Fungsi tidak bisa di-clone. Untuk kunci `"o"`, yang tersimpan adalah
   `{"qty":1}`. Structured clone dibuat saat `put()` dipanggil, jadi perubahan setelahnya tidak ikut.
   Ini juga alasan biaya cloning muncul di main thread, seperti yang diukur di eksperimen.
5. **Datanya bisa dihapus Safari.** Storage yang ditulis lewat script dari situs yang tidak
   dikunjungi selama tujuh hari bisa dihapus, kecuali untuk aplikasi yang ditambahkan ke Home Screen.
   Sinkronkan catatan ke server, ajak pengguna menambahkan aplikasi ke Home Screen kalau mode offline
   penting, dan pastikan aplikasi bisa pulih dengan baik kalau database kosong saat dibuka.
:::

## Sumber primer

- [Storage Standard](https://storage.spec.whatwg.org/): bucket, best-effort vs persistent,
  `estimate()`, dan `persist()`
- [HTML Standard: Web storage](https://html.spec.whatwg.org/multipage/webstorage.html)
- [Indexed Database API 3.0](https://w3c.github.io/IndexedDB/) dan
  [HTML Standard: structured clone](https://html.spec.whatwg.org/multipage/structured-data.html)
- [MDN: Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [web.dev: Storage for the web](https://web.dev/articles/storage-for-the-web)
- [WebKit: Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
  (batas tujuh hari untuk storage yang ditulis script)
