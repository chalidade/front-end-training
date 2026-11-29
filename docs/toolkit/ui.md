# @chalidade/ui

Komponen React yang aksesibel dan *headless*: paket ini mengurus struktur, ARIA, fokus, dan
keyboard sesuai [WAI-ARIA Authoring Practices (APG)](https://www.w3.org/WAI/ARIA/apg/), sedangkan
tampilannya sepenuhnya milikmu. Komponen pertama adalah **Tabs**. Komponen lain (Dialog, Combobox,
…) akan menyusul satu per satu.

```bash
pnpm add @chalidade/ui
# atau
npm install @chalidade/ui
```

::: warning Belum dipublish
Package ini belum dipublish ke npm. Sementara ini, salin source-nya dari
[GitHub](https://github.com/chalidade/front-end-training/tree/main/packages/ui/src).
:::

## Kenapa headless?

Bagian yang sulit dari komponen seperti Tabs bukan tampilannya, tapi perilakunya: id yang
menghubungkan tab dengan panelnya, *roving tabindex*, panah yang berputar, tab yang di-disable,
dan perbedaan aktivasi otomatis atau manual. Perilaku itu sama di semua design system, sedangkan
tampilannya berbeda. Jadi paket ini hanya menulis bagian yang sama, dan tampilan diatur lewat
`className` dan atribut `data-*`. Pola yang sama dipakai Radix, React Aria, dan Headless UI.

## Tabs

```tsx
import { Tab, TabList, TabPanel, Tabs } from "@chalidade/ui";

<Tabs defaultValue="akun">
  <TabList aria-label="Pengaturan">
    <Tab value="akun">Akun</Tab>
    <Tab value="billing">Billing</Tab>
    <Tab value="catatan" disabled>Catatan</Tab>
  </TabList>
  <TabPanel value="akun">…</TabPanel>
  <TabPanel value="billing">…</TabPanel>
  <TabPanel value="catatan">…</TabPanel>
</Tabs>
```

| Prop `<Tabs>` | Default | Arti |
| --- | --- | --- |
| `value` / `onValueChange` | | mode controlled |
| `defaultValue` | `""` | tab aktif pertama kali (uncontrolled) |
| `orientation` | `"horizontal"` | `"vertical"` memakai panah atas/bawah dan `aria-orientation="vertical"` |
| `activation` | `"automatic"` | `"manual"`: panah hanya memindah fokus, Enter/Spasi yang memilih |

Semua komponen meneruskan prop HTML lain (`className`, `style`, handler) ke elemen aslinya.

### Keyboard

| Tombol | Perilaku |
| --- | --- |
| <kbd>Tab</kbd> | masuk ke tab yang **aktif** (bukan tab pertama), lalu ke panel, lalu keluar |
| <kbd>→</kbd> / <kbd>←</kbd> (vertical: <kbd>↓</kbd> / <kbd>↑</kbd>) | tab berikutnya / sebelumnya, berputar di ujung, melewati yang disabled |
| <kbd>Home</kbd> / <kbd>End</kbd> | tab pertama / terakhir |
| <kbd>Enter</kbd> / <kbd>Spasi</kbd> | memilih tab yang difokus (berguna di mode `manual`) |

Pakai `activation="manual"` kalau membuka panel itu mahal, misalnya memicu request. Dengan mode
otomatis, menekan panah tiga kali berarti tiga request.

### Styling

Setiap tab dan panel punya `data-state="active"` atau `"inactive"`, dan `TabList` punya
`data-orientation`. Contoh dengan [`@chalidade/tokens`](/toolkit/tokens):

```css
[role="tablist"] { display: flex; gap: var(--fet-space-1); border-bottom: 1px solid var(--fet-theme-border); }
[role="tab"] { padding: var(--fet-space-2) var(--fet-space-3); color: var(--fet-theme-fg-muted); background: none; border: 0; border-bottom: 2px solid transparent; }
[role="tab"][data-state="active"] { color: var(--fet-theme-fg); border-bottom-color: var(--fet-theme-primary); }
[role="tab"]:focus-visible, [role="tabpanel"]:focus-visible { outline: 2px solid var(--fet-theme-focus-ring); outline-offset: 2px; }
[role="tablist"][data-orientation="vertical"] { flex-direction: column; border-bottom: 0; }
```

Memakai selektor `[role="tab"][data-state="active"]` alih-alih kelas `.active` punya efek samping
yang bagus: kalau ARIA-nya salah, tampilannya ikut salah, jadi bug aksesibilitas ketahuan saat
dilihat.

## Eksperimen: keyboard sungguhan di Chromium

Komponen di-bundle dengan esbuild, dijalankan di Chromium (Playwright), dengan tombol "sebelum" dan
"sesudah" di sekitarnya. Fokus dimulai dari tombol "sebelum", lalu tombol ditekan berurutan.

```text
--- automatic
Tab        fokus=tab:Akun               terpilih=Akun
ArrowRight fokus=tab:Billing            terpilih=Billing
ArrowRight fokus=tab:Catatan            terpilih=Catatan
Enter      fokus=tab:Catatan            terpilih=Catatan
Tab        fokus=tabpanel:Isi catatan   terpilih=Catatan
Tab        fokus=button:sesudah         terpilih=Catatan
--- manual
Tab        fokus=tab:Akun               terpilih=Akun
ArrowRight fokus=tab:Billing            terpilih=Akun
ArrowRight fokus=tab:Catatan            terpilih=Akun
Enter      fokus=tab:Catatan            terpilih=Catatan
Tab        fokus=tabpanel:Isi catatan   terpilih=Catatan
Tab        fokus=button:sesudah         terpilih=Catatan
```

Yang terlihat dari sini:

- **Satu kali <kbd>Tab</kbd> melewati seluruh tablist.** Berkat *roving tabindex* (hanya tab aktif
  yang `tabIndex=0`), pengguna keyboard tidak perlu menekan Tab tiga kali untuk melewati tiga tab.
- **Mode manual memisahkan fokus dan pilihan.** Fokus bergerak, tapi panel baru berganti setelah
  <kbd>Enter</kbd>. Enter bekerja tanpa kode tambahan karena tab adalah `<button>`.
- **Panel ada di urutan Tab**, jadi pengguna keyboard langsung sampai ke isinya, sama seperti
  contoh di APG.

Pohon aksesibilitas yang dilihat pembaca layar (`ariaSnapshot` Playwright):

```text
- button "sebelum"
- tablist "Pengaturan":
  - tab "Akun" [selected]
  - tab "Billing"
  - tab "Catatan"
- tabpanel "Akun": Isi akun
- button "sesudah"
```

Panel mendapat nama "Akun" dari `aria-labelledby` yang menunjuk ke tab-nya. Panel yang tidak aktif
tidak muncul sama sekali karena atribut `hidden`.

## Keputusan desain

- **Panel yang tidak aktif tetap ter-mount** (`hidden`, bukan dihapus), jadi isian form dan posisi
  scroll tidak hilang saat berpindah tab. Kalau panel berat, render isinya secara kondisional di
  dalam `TabPanel`.
- **Urutan tab dibaca dari DOM** saat tombol ditekan, bukan dari daftar yang didaftarkan lewat
  context. Lebih sedikit kode, dan tab yang dirender kondisional tetap berurutan dengan benar.
- **Belum ada dukungan RTL** untuk arah panah. Di halaman `dir="rtl"`, panah kanan tetap ke tab
  berikutnya di DOM. Lihat [deep dive i18n](/deep-dives/i18n) untuk kenapa ini penting.

## Konsep terkait

[02 HTML](/roadmap/02-html) (semantik, ARIA, keyboard),
[07 Framework](/roadmap/07-framework) (compound components, controlled vs uncontrolled), dan
[deep dive Design system](/deep-dives/design-system) (headless vs styled).

## Belajar dari source-nya

Latihan yang disarankan: baca
[`Tabs.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Tabs.tsx),
lalu jawab sebelum melihat test-nya. Kenapa tab yang aktif, bukan tab pertama, yang mendapat
`tabIndex=0`? Apa yang rusak kalau `Tab` dirender sebagai `<div role="tab">`, bukan `<button>`?
Tambahkan dukungan `dir="rtl"`, lalu tulis test-nya.
