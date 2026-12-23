# Deep Dive: Event Loop

> Terkait: [04 JavaScript](../roadmap/04-javascript.md), [16 Performance](../roadmap/16-performance.md)

## Pertanyaan pembuka

Kenapa `await` di dalam handler klik bisa membuat UI terasa lambat? Kenapa animasi tersendat
padahal "JavaScript-nya async"? Kenapa `setTimeout(fn, 0)` tidak pernah benar-benar 0 ms?

## Model mental

JavaScript di browser berjalan di **satu thread utama** yang juga dipakai untuk style, layout, dan
paint. Event loop adalah algoritma yang memutuskan **pekerjaan apa yang jalan berikutnya** di thread
itu. Satu putaran (secara sederhana):

```
1. Ambil SATU task dari salah satu task queue (dipilih browser) → jalankan sampai selesai
2. Jalankan SEMUA microtask sampai queue kosong (termasuk microtask yang ditambahkan selama proses)
3. Jika saatnya render (biasanya ~16,7 ms di layar 60 Hz):
     a. jalankan callback requestAnimationFrame
     b. style → layout → paint (dan composite di thread lain)
4. Jika masih ada waktu luang: requestIdleCallback
5. Ulangi
```

Konsekuensi penting:
- **Task** (`setTimeout`, event user, `postMessage`, I/O) berjalan satu per satu, dan render bisa terjadi di antaranya.
- **Microtask** (`Promise.then`, `await` lanjutan, `queueMicrotask`, `MutationObserver`) dikuras habis sebelum browser boleh render. Microtask yang menjadwalkan microtask tanpa henti akan **membekukan halaman**, sedangkan task yang menjadwalkan task tidak.
- **rAF** berjalan tepat sebelum render, sehingga tempat terbaik untuk menulis ke DOM/style untuk animasi.

## Mekanisme detail

- Ada **beberapa task queue** (misalnya input user, timer, networking). Spesifikasi memberi browser
  kebebasan memilih queue mana yang diprioritaskan. Chrome memprioritaskan input agar responsif.
- `setTimeout` punya clamping minimal 4 ms setelah 5 level nesting, dan di tab background bisa
  di-throttle sampai 1 detik atau lebih.
- `await x` sama dengan `Promise.resolve(x).then(lanjutan)`, jadi kode setelah `await` adalah microtask.
- Render step bisa dilewati kalau tidak ada perubahan visual atau kalau browser memutuskan frame
  tidak perlu (tab tersembunyi).
- **Long task** = task di atas 50 ms. Selama long task berjalan, input user menunggu → INP buruk.

## Eksperimen

1. **Urutan eksekusi.** Jalankan di console dan jelaskan hasilnya:
   ```js
   setTimeout(() => console.log("timeout"));
   requestAnimationFrame(() => console.log("rAF"));
   Promise.resolve().then(() => console.log("microtask"));
   console.log("sync");
   ```
   Ulangi 10 kali. Kenapa posisi `rAF` vs `timeout` berubah-ubah?
2. **Microtask membekukan render.** Bandingkan:
   ```js
   function loopTask() { setTimeout(loopTask); }          // halaman tetap responsif
   function loopMicro() { queueMicrotask(loopMicro); }    // halaman beku (simpan kerja dulu!)
   ```
3. **Memecah long task.** Proses 1 juta item dalam satu loop, lalu pecah per 5 ms dengan
   `await scheduler.yield()` (atau `setTimeout` sebagai fallback). Rekam keduanya di Performance
   panel dan bandingkan long task-nya.

## Implikasi praktis

- Pekerjaan berat setelah klik: tampilkan feedback dulu, lalu *yield* sebelum lanjut, supaya browser sempat paint.
- Jangan baca layout (`getBoundingClientRect`) di tengah tulis style di loop, karena memaksa layout sinkron.
- Untuk animasi berbasis JS, gunakan `requestAnimationFrame`, bukan `setInterval`.
- Untuk komputasi di atas ~50 ms, pindahkan ke Web Worker.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Semua latihan bisa dijalankan di console browser. Hasil
di jawaban diukur di Chromium 158.

1. Tulis urutan output kode ini:
   ```js
   console.log("A");
   setTimeout(() => console.log("B"));
   Promise.resolve().then(() => {
     console.log("C");
     setTimeout(() => console.log("D"));
     queueMicrotask(() => console.log("E"));
   });
   console.log("F");
   ```
2. Apa urutan angka yang tercetak?
   ```js
   async function f() { console.log(1); await null; console.log(2); }
   f();
   console.log(3);
   ```
3. Handler klik menjalankan `button.textContent = "Memuat..."`, lalu perhitungan sinkron selama
   300 ms, lalu `button.textContent = "Selesai"`. Apakah pengguna pernah melihat teks "Memuat..."?
   Bagaimana memperbaikinya tanpa memindahkan perhitungan ke worker?
4. Sebuah fungsi memanggil dirinya lagi dengan `setTimeout(tick, 0)` sepuluh kali berturut-turut.
   Berapa jeda antar panggilan yang kamu perkirakan, dan apakah jedanya sama dari awal sampai akhir?
5. `setTimeout(fn, 0)` dijadwalkan, lalu kode mengantre microtask yang terus mengantre microtask
   baru selama 200 ms. Kapan `fn` berjalan? Apa yang terjadi kalau rantai microtask itu tidak
   pernah berhenti?

::: details Jawaban
1. **`A F C E B D`.** `A` dan `F` sinkron. Setelah script selesai, semua microtask dikuras: `C`
   berjalan dan menambah microtask `E`, yang ikut dikuras sebelum task berikutnya. Baru setelah itu
   task timer berjalan sesuai urutan dijadwalkan: `B` lebih dulu karena dijadwalkan sebelum `D`.
2. **`1 3 2`.** Badan fungsi `async` berjalan sinkron sampai `await` pertama. Kode setelah `await`
   menjadi microtask, jadi `console.log(3)` berjalan lebih dulu.
3. **Tidak.** Browser hanya bisa render di antara task, dan handler belum selesai. Diukur dengan
   loop `requestAnimationFrame`: selama blok sinkron 300 ms, tidak ada satu frame pun (0 callback
   rAF). Saat render berikutnya, teksnya sudah "Selesai". Perbaikannya: setelah mengubah teks, beri
   browser kesempatan paint sebelum lanjut, misalnya
   `await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))` atau
   `await scheduler.yield()`, lalu pecah perhitungan menjadi potongan kecil.
4. **Beberapa panggilan pertama hampir 0 ms, lalu sekitar 4 ms.** Hasil terukur:
   `0.1 0.0 0.0 0.0 0.0 0.0 4.2 4.2 5.6 4.1` ms. Setelah timer bersarang lebih dari lima level,
   spesifikasi HTML mewajibkan jeda minimal 4 ms. Di tab background, jedanya bisa jauh lebih besar.
5. **`fn` baru berjalan setelah sekitar 200 ms** (terukur 201 ms), karena microtask harus kosong
   sebelum event loop boleh mengambil task berikutnya. Kalau rantainya tidak pernah berhenti, timer,
   event klik, dan render tidak pernah mendapat giliran, dan halaman membeku. Rantai `setTimeout`
   tidak punya masalah ini karena setiap panggilan adalah task terpisah.
:::

## Sumber primer

- [HTML Standard: Event loops](https://html.spec.whatwg.org/multipage/webappapis.html#event-loops)
- Jake Archibald, *In The Loop* (JSConf.Asia 2018)
- [web.dev: Optimize long tasks](https://web.dev/articles/optimize-long-tasks)
