# @chalidade/elements

Web Components tanpa dependensi yang menambahkan perilaku aksesibel ke HTML biasa. Bisa dipakai
di halaman mana pun (HTML statis, Astro, Rails, WordPress, atau di dalam React/Vue) tanpa
framework. Isinya **`<fet-tabs>`**, versi Web Component dari [Tabs di `@chalidade/ui`](/toolkit/ui#tabs),
dan **`<fet-rating>`**, input rating yang ikut form lewat `ElementInternals`.

```bash
pnpm add @chalidade/elements
# atau
npm install @chalidade/elements
```

::: warning Belum dipublish
Package ini belum dipublish ke npm. Sementara ini, salin source-nya dari
[GitHub](https://github.com/chalidade/front-end-training/tree/main/packages/elements/src).
:::

::: tip Latihan dulu
`<fet-tabs>` dan `<fet-rating>` adalah proyek latihan tingkat Dasar dan Menengah di
[15 Web Components](/roadmap/15-web-components). Coba buat sendiri dulu, lalu bandingkan dengan
source paket ini.
:::

## "HTML web component", bukan widget

Banyak Web Component merender seluruh isinya sendiri di dalam shadow DOM. `<fet-tabs>` sengaja
tidak begitu: **markup-nya milikmu**, dan elemen ini hanya menambahkan perilaku setelah
JavaScript jalan. Pendekatan ini sering disebut *HTML web components*.

```html
<fet-tabs value="akun">
  <div role="tablist" aria-label="Pengaturan">
    <button data-tab="akun">Akun</button>
    <button data-tab="billing">Billing</button>
    <button data-tab="catatan" disabled>Catatan</button>
  </div>
  <section data-panel="akun">…</section>
  <section data-panel="billing">…</section>
  <section data-panel="catatan">…</section>
</fet-tabs>

<script type="module">
  import { defineFetTabs } from "@chalidade/elements";
  defineFetTabs(); // atau defineFetTabs("app-tabs") untuk nama lain
</script>
```

Keuntungannya:

- **Berguna sebelum JavaScript jalan.** Tanpa JS (atau saat JS gagal dimuat), semua panel tetap
  terlihat dan bisa dibaca. Ini *progressive enhancement*.
- **Styling biasa.** Tidak ada shadow DOM, jadi CSS global dan design tokens langsung berlaku.
  Pakai `[role="tab"][data-state="active"]` seperti di `@chalidade/ui`.
- **Server-rendered.** HTML-nya bisa datang dari server mana pun, tanpa hydration.

## API

| Atribut / properti | Default | Arti |
| --- | --- | --- |
| `value` | tab pertama yang tidak disabled | tab aktif; bisa diubah lewat atribut atau `el.value = "…"` |
| `activation` | `automatic` | `manual`: panah hanya memindah fokus, Enter/Spasi yang memilih |
| `orientation` | `horizontal` | `vertical`: panah atas/bawah dan `aria-orientation="vertical"` |

| Event | Kapan |
| --- | --- |
| `change` | pengguna memilih tab lain (klik atau panah). `event.detail.value` berisi tab baru. Mengubah `el.value` dari kode tidak memicu event ini, sama seperti `input.value`. |

Keyboard sama dengan [Tabs di `@chalidade/ui`](/toolkit/ui#keyboard): panah dengan wrap,
<kbd>Home</kbd>/<kbd>End</kbd>, tab disabled dilewati, dan satu <kbd>Tab</kbd> melewati seluruh
tablist (roving tabindex). Tab dan panel yang ditambahkan belakangan (misalnya dari `fetch`) ikut
diatur lewat `MutationObserver`.

Paket ini tidak mendaftarkan elemen apa pun saat diimpor. Panggil `defineFetTabs()` sekali;
memanggilnya lagi aman.

## Eksperimen: sebelum dan sesudah upgrade

Halaman yang sama dibuka di Chromium (Playwright). Pohon aksesibilitas diambil sebelum dan
sesudah `defineFetTabs()` dipanggil.

```text
--- sebelum defineFetTabs()
panel terlihat: akun,billing,catatan
- button "sebelum"
- tablist "Pengaturan":
  - button "Akun"
  - button "Billing"
  - button "Catatan"
- text: Isi akun Isi billing Isi catatan
- button "sesudah"
--- sesudah defineFetTabs()
panel terlihat: billing
- button "sebelum"
- tablist "Pengaturan":
  - tab "Akun"
  - tab "Billing" [selected]
  - tab "Catatan"
- tabpanel "Billing": Isi billing
- button "sesudah"
Tab        fokus=tab:Billing
ArrowRight fokus=tab:Catatan
ArrowRight fokus=tab:Akun
Tab        fokus=tabpanel:Isi akun
Tab        fokus=button:sesudah
```

Sebelum upgrade, halaman tetap utuh: tiga tombol dan semua isinya bisa dibaca. Sesudah upgrade,
tombol menjadi `tab`, hanya panel aktif yang terlihat, dan <kbd>Tab</kbd> langsung masuk ke tab
yang aktif (`Billing`, dari atribut `value`), bukan tab pertama.

**Ukuran.** Hasil bundle esbuild yang di-minify:

```text
<fet-tabs> saja                         2.869 byte, gzip 1.206 byte
contoh Tabs @chalidade/ui + React 19    225.542 byte, gzip 69.889 byte
```

Perbandingan ini tidak adil untuk aplikasi yang sudah memakai React, karena React-nya sudah
dibayar. Tapi untuk halaman yang hanya butuh satu widget interaktif (blog, dokumentasi, halaman
marketing), selisih ~1 KB dan ~70 KB itu nyata.

## `<fet-rating>`: input form lewat ElementInternals

Komponen kedua adalah input rating yang **ikut form seperti `<input>` biasa**. Ini contoh jawaban
untuk proyek latihan tingkat Menengah di [15 Web Components](/roadmap/15-web-components).

```html
<form>
  <label for="nilai">Nilai kursus</label>
  <fet-rating id="nilai" name="nilai" value="2" required>
    <!-- fallback opsional untuk halaman tanpa JS -->
    <select name="nilai"><option>1</option><option selected>2</option>…</select>
  </fet-rating>
  <button>Kirim</button>
</form>

<script type="module">
  import { defineFetRating } from "@chalidade/elements";
  defineFetRating();
</script>
```

`static formAssociated = true` dan `this.attachInternals()` membuat browser memperlakukan elemen
ini sebagai kontrol form sungguhan:

| Fitur form | Lewat |
| --- | --- |
| nilai di `FormData` dan saat submit | `internals.setFormValue()`, kosong (`null`) kalau belum diisi |
| `required` memblokir submit, `:invalid`, `validationMessage` | `internals.setValidity({ valueMissing: true }, pesan)` |
| `form.reset()` kembali ke atribut `value` | `formResetCallback()` |
| `<fieldset disabled>` | `formDisabledCallback()` |
| autofill/riwayat (back-forward) | `formStateRestoreCallback()` |
| `<label for>` memberi nama dan memindah fokus | otomatis untuk elemen form-associated |
| `role="slider"`, `aria-valuenow`, `aria-valuetext` | `internals.role`, `internals.ariaValueNow`, … tanpa menulis atribut |

| Atribut / properti | Default | Arti |
| --- | --- | --- |
| `value` | `0` | nilai **awal** (dipakai lagi saat reset). Properti `el.value` adalah nilai sekarang, sama seperti `<input>` |
| `max` | `5` | jumlah bintang |
| `name`, `required`, `disabled`, `readonly` | | sama seperti input biasa |
| `required-message` | `Pilih salah satu nilai.` | pesan validasi kalau `required` dan kosong |

Keyboard: <kbd>→</kbd>/<kbd>↑</kbd> naik, <kbd>←</kbd>/<kbd>↓</kbd> turun (tidak sampai kosong),
<kbd>Home</kbd>/<kbd>End</kbd>, angka <kbd>1</kbd>–<kbd>9</kbd> langsung, dan
<kbd>Backspace</kbd>/<kbd>Delete</kbd> mengosongkan (kecuali `required`). Klik bintang yang sedang
aktif juga mengosongkan. Event `input` dan `change` (`event.detail.value`) hanya dari pengguna.
Styling lewat `::part(star)`, `::part(filled)`, `--fet-rating-color`, `--fet-rating-empty`, dan
`:state(disabled)`.

### Eksperimen: form sungguhan di Chromium

Halaman di atas (plus `<fet-rating name="lain" value="4">` di dalam `<fieldset>`) dibuka di
Chromium 158 lewat Playwright:

```text
sebelum define  FormData = [["nilai","2"]]                  ← dari <select> fallback
sesudah define  FormData = [["nilai","2"],["lain","4"]]     ← select fallback dimatikan
AX: slider "Nilai kursus" value="2" valuemin=0 valuemax=5   ← nama dari <label for>
attr di elemen: id,name,value,required,tabindex             ← role/aria tidak ditulis ke DOM
klik label -> fokus: nilai
End, ArrowLeft      FormData = [["nilai","4"],["lain","4"]]
Backspace (required) value = 4
value=0, requestSubmit: {"sent":false,"valid":false,"msg":"Pilih salah satu nilai.","invalid":"nilai"}
form.reset()        FormData = [["nilai","2"],["lain","4"]]
fieldset disabled   FormData = [["nilai","2"]] | r2 :disabled = true
```

Yang menarik: **tidak ada satu pun atribut ARIA di DOM**, tapi pohon aksesibilitas Chromium tetap
melihat slider bernama "Nilai kursus" dengan nilai 2 dari 5. Itu semantik default dari
`ElementInternals`. Kalau pemakai menulis `aria-valuetext="dua bintang"` di elemen, atribut itu
yang menang. Form dengan rating kosong tidak terkirim (`sent: false`), persis seperti
`<input required>`.

Ukuran: bundle minified `<fet-rating>` saja 5.096 byte, gzip 2.051 byte.

## Keputusan desain

- **`<fet-tabs>` tanpa shadow DOM, `<fet-rating>` dengan shadow DOM.** Tabs punya markup yang
  bermakna (tombol dan panel milikmu), jadi cukup ditambah perilaku. Rating tidak punya markup
  yang perlu dipertahankan: bintangnya hanya dekorasi (`aria-hidden`) di shadow root, sementara
  semantiknya ada di elemen host lewat `ElementInternals`, jadi tidak ada relasi ARIA lintas-root.
- **Kenapa tidak di shadow DOM untuk Tabs.** Shadow DOM berguna untuk widget yang isinya harus terisolasi, tapi
  membuat styling dari luar dan relasi ARIA lintas-root lebih sulit (`aria-controls` tidak bisa
  menunjuk id di shadow root lain). Lihat [deep dive Accessibility tree](/deep-dives/accessibility-tree).
- **Atribut `data-tab`/`data-panel`, bukan urutan.** Pasangan tab dan panel eksplisit, jadi
  markup bisa diatur bebas.
- **Aman di SSR.** Modul bisa diimpor di Node tanpa `HTMLElement`; hanya `defineFetTabs()` yang
  butuh browser.

## Konsep terkait

[15 Web Components](/roadmap/15-web-components) (custom elements, lifecycle),
[02 HTML](/roadmap/02-html) (ARIA, keyboard), dan
[`@chalidade/ui`](/toolkit/ui) (versi React dari komponen yang sama).

## Belajar dari source-nya

Latihan yang disarankan: baca
[`FetTabs.ts`](https://github.com/chalidade/front-end-training/blob/main/packages/elements/src/FetTabs.ts),
lalu jawab sebelum melihat test-nya. Kenapa `MutationObserver` hanya mengamati `childList`, bukan
atribut? Kenapa `defineFetTabs` mendaftarkan subclass baru, bukan `FetTabs` langsung?

Lalu [`FetRating.ts`](https://github.com/chalidade/front-end-training/blob/main/packages/elements/src/FetRating.ts):
kenapa atribut `value` berhenti menimpa nilai setelah pengguna memilih (flag `#dirty`)? Kenapa
`setFormValue(null)` saat kosong, bukan `"0"`? Apa yang terjadi di browser yang belum mendukung
ARIA di `ElementInternals`?
