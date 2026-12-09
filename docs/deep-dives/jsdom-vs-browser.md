# Deep Dive: jsdom vs Browser Sungguhan, Apa yang Bisa Dibuktikan Test

> Terkait: [11 Testing](../roadmap/11-testing.md), [02 HTML](../roadmap/02-html.md). Deep dive lain:
> [Browser Rendering Pipeline](browser-rendering-pipeline.md), [Accessibility tree](accessibility-tree.md)

## Pertanyaan pembuka

Test komponen di repo ini berjalan di jsdom dan semuanya hijau. Apakah itu berarti komponennya
benar di browser? Coba pikirkan: kenapa `getBoundingClientRect()` di test selalu mengembalikan 0?
Kenapa test Dialog di repo ini harus membuat stub `showModal()` sendiri? Kenapa `fireEvent.click()`
memanggil handler tapi tidak memindah fokus? Dan kalau test bisa memfokus tombol yang
`display: none`, apa yang sebenarnya sedang diuji?

## Model mental

**jsdom adalah implementasi standar DOM dan HTML dalam JavaScript, tanpa mesin rendering.** Ia
punya pohon elemen, event, selector, form, dan sebagian CSSOM. Ia **tidak** punya layout, paint,
compositing, atau UI browser. Semua yang bergantung pada "di mana dan seberapa besar sesuatu
tergambar di layar" tidak bisa dijawab olehnya.

```text
                 Browser sungguhan                         jsdom
  HTML ─► DOM ─► Style ─► Layout ─► Paint ─► Composite      HTML ─► DOM ─► (sebagian) Style
           │       │        │                                       │          │
           └── event, fokus, a11y tree, API platform ──┘           event    getComputedStyle
                                                                    ▲
                                       tidak ada layout: ukuran 0, tidak ada elemen di titik (x, y)
```

Dari sini muncul tiga kelompok celah:

1. **Geometri dan visibilitas.** Ukuran, posisi, scroll, elemen di titik tertentu, dan apakah
   sesuatu benar-benar terlihat. Tanpa layout, semuanya nol atau tidak ada.
2. **API platform yang belum diimplementasikan.** jsdom mengikuti spesifikasi, tapi tidak semua
   bagian spesifikasi sudah ditulis. Contohnya `showModal()`, `scrollIntoView()`,
   `IntersectionObserver`, `matchMedia`, dan bagian form dari `ElementInternals`.
3. **Input sungguhan.** Event yang dibuat dari kode (`dispatchEvent`, `fireEvent`) adalah event
   *untrusted*, dan **di browser pun** event seperti ini tidak memicu default action. Keyboard dan
   mouse sungguhan menghasilkan rangkaian event lengkap: `pointerdown`, `mousedown`, perpindahan
   fokus, `mouseup`, `click`, dan seterusnya.

## Mekanisme detail

### 1. Bagaimana test runner memakai jsdom

Vitest (dan Jest) menjalankan test di Node. Dengan `environment: "jsdom"`, runner membuat satu
`JSDOM` untuk setiap file test, lalu memasang `window`, `document`, `HTMLElement`, dan kawan-kawannya
sebagai global. Kode komponen tidak tahu bahwa ia tidak sedang di browser, sampai ia memanggil
sesuatu yang tidak ada. Karena lingkungan dibuat per file, biaya pembuatannya dibayar per file,
bukan per test.

### 2. CSS dihitung sebagian, layout tidak sama sekali

jsdom mem-parse `<style>` dan menjalankan cascade untuk sebagian properti, jadi
`getComputedStyle(el).display` dan `width` (nilai deklarasinya) bisa dibaca. Tapi tidak ada tahap
layout yang mengubah `width: 200px` menjadi kotak selebar 200 piksel di layar. Akibatnya
`getBoundingClientRect()`, `offsetWidth`, `clientHeight`, dan `scrollTop` bernilai 0, dan
`elementFromPoint()` tidak tersedia. Komponen yang menghitung posisi (popover, virtual list,
tooltip) tidak bisa diuji kebenarannya di sini.

### 3. Fokus dan visibilitas tanpa rendering

Di browser, elemen yang tidak di-render (`display: none`, `hidden`, di dalam `inert`) tidak bisa
difokus. Menentukan "tidak di-render" butuh style dan layout, jadi jsdom melewatkan pemeriksaan itu.
`innerText`, yang definisinya bergantung pada rendering ("teks seperti yang terlihat"), tidak
diimplementasikan sama sekali. Test yang mengecek "fokus pindah ke tombol X" bisa hijau padahal
tombol X tersembunyi.

### 4. Stub adalah asumsi yang ditulis dalam kode

Saat API tidak ada, test membuat stub. Repo ini melakukannya beberapa kali:

- Test `Dialog` mengganti `showModal()` dan `close()` dengan stub yang mengatur atribut `open` dan
  memfokus elemen pertama.
- Test `<fet-rating>` membuat stub `setFormValue` dan `setValidity`.
- Test `useMediaQuery` memasang `matchMedia` palsu, dan test `useIntersectionObserver` memasang
  observer palsu.
- `Combobox` memanggil `scrollIntoView?.()` dengan optional chaining, karena jsdom tidak punya method itu.

Stub membuat test bisa berjalan, tapi ia hanya menguji bahwa komponen **memanggil** API dengan
benar menurut asumsimu tentang API itu. Kalau asumsinya salah (misalnya stub `showModal()` memfokus
elemen pertama, padahal browser memakai aturan autofocus yang lebih rumit), test tetap hijau. Karena
itu setiap komponen di `@chalidade/ui` dan `@chalidade/elements` punya bagian "Eksperimen di
Chromium" di docs-nya: stub di unit test, perilaku sungguhan diverifikasi di browser.

### 5. Event sintetis vs input sungguhan

`fireEvent.click(el)` dari Testing Library hanya memanggil `el.dispatchEvent(new MouseEvent("click"))`.
Hasilnya, handler `onClick` terpanggil, tapi tidak ada `mousedown`, tidak ada perpindahan fokus,
dan tidak ada blur pada elemen sebelumnya. `fireEvent.keyDown(button, { key: "Enter" })` memicu
handler `keydown`, tapi tidak menghasilkan `click`, karena browser hanya menjalankan default action
untuk event *trusted*. Ini bukan kekurangan jsdom saja: event yang sama di-dispatch di Chromium juga
tidak memicu default action.

`@testing-library/user-event` mendekati perilaku asli dengan menyimulasikan rangkaian event dan
default action-nya sendiri. Tapi itu tetap simulasi berdasarkan model library tersebut, bukan
browser.

### 6. Pilihan lingkungan

| Lingkungan | Cocok untuk | Tidak bisa membuktikan |
| --- | --- | --- |
| Node tanpa DOM | logika murni, util, reducer, parser | apa pun tentang DOM |
| jsdom / happy-dom | struktur DOM, ARIA, state komponen, handler | layout, visibilitas, fokus nyata, API yang belum ada |
| Browser sungguhan (Vitest browser mode, Playwright component test) | fokus, keyboard, layout, API platform | integrasi dengan backend sungguhan |
| E2E (Playwright, Cypress) | alur pengguna lengkap | (lambat; tidak cocok untuk setiap kombinasi state) |

happy-dom adalah alternatif jsdom yang lebih cepat dengan model yang sama: DOM tanpa layout, dan
dengan celah API yang berbeda. Jadi memindah test dari jsdom ke happy-dom tidak menutup celah
kelompok 1 dan 3.

## Eksperimen

Probe yang sama dijalankan di jsdom 25.0.1 (versi yang dipakai repo ini) dan Chromium (Playwright
headless) di container Linux dengan 4 CPU. Semua angka adalah hasil asli.

**1. Satu skrip, dua lingkungan.**

```js
document.body.innerHTML = `
  <style>.lebar { width: 200px; height: 50px; } .sembunyi { display: none; } p { margin: 0 }</style>
  <div class="lebar" id="kotak">isi</div>
  <button class="sembunyi" id="tersembunyi">tersembunyi</button>
  <p id="teks">tampak<span class="sembunyi"> rahasia</span></p>
  <dialog id="dlg">halo</dialog>`;
// lalu: getBoundingClientRect, offsetWidth, getComputedStyle, focus() ke tombol tersembunyi,
// innerText/textContent, elementFromPoint, typeof berbagai API, attachInternals(), dst.
```

```text
probe                                 | jsdom 25       | Chromium
getBoundingClientRect().width         | 0              | 200
offsetWidth                           | 0              | 200
getComputedStyle(...).width           | 200px          | 200px
getComputedStyle(tersembunyi).display | none           | none
focus() ke elemen display:none        | tersembunyi    | body
innerText (span display:none)         | undefined      | "tampak"
textContent                           | "tampak rahasia" | "tampak rahasia"
elementFromPoint(10, 10)              | undefined      | kotak
dialog.showModal                      | undefined      | function
el.scrollIntoView                     | undefined      | function
IntersectionObserver                  | undefined      | function
ResizeObserver                        | undefined      | function
window.matchMedia                     | undefined      | function
ElementInternals.setFormValue         | undefined      | function
internals.role = ...                  | TypeError      | ok
CSS.supports                          | undefined      | function
```

Yang bisa dibaca dari sini:

- **Cascade berjalan, layout tidak.** Kedua lingkungan sepakat bahwa `width` yang dideklarasikan
  adalah `200px`, tapi hanya Chromium yang benar-benar menggambar kotak selebar 200 piksel.
- **Fokus ke elemen tersembunyi berhasil di jsdom**, sedangkan di Chromium fokus tetap di `body`.
  Test "fokus pindah ke tombol" bisa hijau di jsdom untuk tombol yang tidak terlihat sama sekali.
- **`innerText` tidak ada di jsdom.** Kode yang memakainya mendapat `undefined`, bukan error,
  jadi bug-nya bisa diam-diam lolos.
- **Enam API yang dipakai komponen dan hook di repo ini tidak ada di jsdom:** `showModal`,
  `scrollIntoView`, `IntersectionObserver`, `ResizeObserver` (dipakai `useVirtualList`),
  `matchMedia`, dan `setFormValue`. Itulah daftar stub yang harus ditulis test-nya. ARIA di `ElementInternals` bahkan ada tapi melempar error saat
  dipakai, dan itu alasan `<fet-rating>` punya jalur fallback ke atribut.

**2. Event sintetis tidak sama dengan input sungguhan, di jsdom maupun di Chromium.**

```js
document.body.innerHTML = `<button id="b">Kirim</button><input id="i">`;
b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
i.focus(); i.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
// lalu di Chromium: page.mouse.click(), page.keyboard.press("Enter"), page.keyboard.press("a")
```

```text
                                     | jsdom | Chromium (event sintetis)
dispatchEvent(click): fokus          | body  | body
dispatchEvent(click): handler        | 1     | 1
dispatchEvent(keydown Enter): click? | 0     | 0
dispatchEvent(keydown a): value      | ""    | ""
event.isTrusted                      | false | false
--- input sungguhan di Chromium (Playwright mouse/keyboard)
klik mouse: fokus=b handler=1 isTrusted=true
Enter di tombol: click=1
ketik a di input: value="a"
```

Event sintetis berperilaku **sama** di kedua lingkungan: handler terpanggil, tapi fokus tidak
pindah, Enter tidak menjadi `click`, dan huruf tidak masuk ke input. Perbedaannya baru muncul saat
input datang dari "pengguna" (`isTrusted=true`). Inilah kenapa test Combobox di repo ini memanggil
`fireEvent.blur()` secara manual, sedangkan eksperimen Chromium-nya cukup memakai `page.click()`.

**3. Berapa biaya lingkungannya?**

Waktu `environment` dari laporan Vitest, tiga kali berturut-turut untuk setiap paket:

```text
packages/utils        (environment: node,  1 file test)   environment 0 ms
packages/react-hooks  (environment: jsdom, 1 file test)   environment 224, 232, 235 ms
packages/elements     (environment: jsdom, 2 file test)   environment 493, 489, 492 ms
```

Dan biaya Chromium dari Playwright di mesin yang sama:

```text
launch 46 ms, page pertama 38 ms, context+page baru 33 ms
launch 38 ms, page pertama 50 ms, context+page baru 33 ms
launch 40 ms, page pertama 37 ms, context+page baru 33 ms
```

jsdom memakan sekitar 230–250 ms **per file test** di sini, karena lingkungan dibuat ulang untuk
setiap file. Meluncurkan Chromium headless dan membuka halaman baru ternyata hanya puluhan
milidetik. Ini tidak berarti browser mode otomatis lebih cepat: runner berbasis browser juga harus
melayani modul lewat dev server dan berkomunikasi dengan proses Node, dan biaya itu tidak diukur di
sini. Tapi anggapan "browser pasti jauh lebih lambat dari jsdom" layak diukur ulang di proyekmu
sendiri, bukan diterima begitu saja.

## Implikasi praktis

- **Uji di jsdom apa yang jsdom pahami:** struktur, role dan nama aksesibel, atribut ARIA, state,
  dan handler. Query dengan `getByRole` tetap bernilai di sini.
- **Jangan menguji geometri atau visibilitas di jsdom.** Kalau komponen bergantung pada ukuran atau
  posisi, uji di browser sungguhan.
- **Perlakukan setiap stub sebagai asumsi yang harus diverifikasi.** Tulis satu test atau
  eksperimen di browser untuk perilaku yang di-stub, walaupun hanya satu skenario.
- **Pilih `user-event` daripada `fireEvent`** untuk interaksi pengguna, dan ingat bahwa keduanya
  tetap simulasi. Fokus, Enter yang memicu submit, dan klik di luar paling aman diuji di browser.
- **Kode yang memakai API opsional harus tahan saat API itu tidak ada** (`scrollIntoView?.()`,
  pengecekan `typeof IntersectionObserver`). Itu berguna untuk test, SSR, dan browser lama sekaligus.
- **Ukur sebelum memilih lingkungan karena alasan kecepatan.** Angka di atas menunjukkan biaya jsdom
  per file tidak kecil.

## Sumber primer

- [jsdom README: Unimplemented parts of the web platform](https://github.com/jsdom/jsdom#unimplemented-parts-of-the-web-platform)
  dan [Pretending to be a visual browser](https://github.com/jsdom/jsdom#pretending-to-be-a-visual-browser)
- [Vitest: Test environment](https://vitest.dev/guide/environment) dan
  [Browser mode](https://vitest.dev/guide/browser/)
- [Testing Library: `fireEvent`](https://testing-library.com/docs/dom-testing-library/api-events) dan
  [`user-event`](https://testing-library.com/docs/user-event/intro)
- [DOM Standard: `isTrusted`](https://dom.spec.whatwg.org/#dom-event-istrusted) dan
  [HTML Standard: focusable areas](https://html.spec.whatwg.org/multipage/interaction.html#focusable-area)
- [HTML Standard: `innerText`](https://html.spec.whatwg.org/multipage/dom.html#the-innertext-idl-attribute)
- [Playwright: Component testing](https://playwright.dev/docs/test-components)
