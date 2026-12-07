# @chalidade/ui

Komponen React yang aksesibel dan *headless*: paket ini mengurus struktur, ARIA, fokus, dan
keyboard sesuai [WAI-ARIA Authoring Practices (APG)](https://www.w3.org/WAI/ARIA/apg/), sedangkan
tampilannya sepenuhnya milikmu. Komponen yang sudah ada: **[Tabs](#tabs)**, **[Dialog](#dialog)**,
**[Combobox](#combobox)**, dan **[Menu](#menu)**. Komponen lain akan menyusul satu per satu.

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

### Eksperimen: keyboard sungguhan di Chromium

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

### Keputusan desain

- **Panel yang tidak aktif tetap ter-mount** (`hidden`, bukan dihapus), jadi isian form dan posisi
  scroll tidak hilang saat berpindah tab. Kalau panel berat, render isinya secara kondisional di
  dalam `TabPanel`.
- **Urutan tab dibaca dari DOM** saat tombol ditekan, bukan dari daftar yang didaftarkan lewat
  context. Lebih sedikit kode, dan tab yang dirender kondisional tetap berurutan dengan benar.
- **Belum ada dukungan RTL** untuk arah panah. Di halaman `dir="rtl"`, panah kanan tetap ke tab
  berikutnya di DOM. Lihat [deep dive i18n](/deep-dives/i18n) untuk kenapa ini penting.

## Dialog

Dialog modal sesuai pola [APG Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/),
dibangun di atas elemen `<dialog>` native dan `showModal()`.

```tsx
import { Dialog, DialogClose, DialogDescription, DialogTitle } from "@chalidade/ui";

const [open, setOpen] = useState(false);

<button onClick={() => setOpen(true)}>Hapus proyek</button>
<Dialog open={open} onOpenChange={setOpen}>
  <DialogTitle>Hapus proyek?</DialogTitle>
  <DialogDescription>Tindakan ini tidak bisa dibatalkan.</DialogDescription>
  <DialogClose>Batal</DialogClose>
  <button onClick={hapus}>Hapus</button>
</Dialog>
```

| Prop `<Dialog>` | Default | Arti |
| --- | --- | --- |
| `open` / `onOpenChange` | wajib | selalu controlled: dialog hanya terbuka atau tertutup lewat state-mu |
| `closeOnBackdropClick` | `true` | matikan untuk dialog berisi form panjang, supaya isian tidak hilang karena salah klik |
| `lockScroll` | `true` | cegah halaman di belakang ikut ter-scroll |

`DialogTitle` wajib ada karena menjadi nama aksesibel dialog. `DialogDescription` opsional.
Isi dialog hanya dirender saat terbuka. Styling memakai `dialog[data-state="open"]` dan
pseudo-element `::backdrop`.

### Kenapa `<dialog>` native?

`showModal()` memberi hal yang dulu harus ditulis sendiri dengan susah payah: konten di luar
dialog menjadi **inert** (tidak bisa difokus, diklik, atau dibaca pembaca layar), dialog tampil di
**top layer** (tidak perlu portal atau z-index), fokus awal masuk ke elemen pertama, dan Escape
memicu event `cancel`. Komponen ini hanya menambahkan yang belum ada:

- **State React yang berkuasa.** Escape dan `<form method="dialog">` biasanya menutup dialog
  langsung di DOM. Komponen ini mencegahnya lalu memanggil `onOpenChange(false)`, jadi state React
  dan DOM tidak pernah berbeda.
- **Label ARIA** dari `DialogTitle` dan `DialogDescription`.
- **Klik backdrop**: klik di backdrop tercatat sebagai klik pada elemen `<dialog>` di luar kotaknya.
- **Kunci scroll** dan **fokus kembali ke pemicu** saat dialog ditutup.

### Eksperimen: fokus, inert, dan Escape di Chromium

Halaman berisi tombol "Hapus proyek", sebuah tautan, dan konten setinggi 3000px. Dialog berisi
satu input dan dua tombol.

```text
buka          open=true fokus=input:Ketik nama proyek overflow=hidden
Tab x5        button:Batal → button:Hapus → body → input:Ketik nama proyek → button:Batal
AX tree       dialog:Hapus proyek?, textbox:Ketik nama proyek, button:Batal, button:Hapus
elemen di titik tautan belakang: dialog
scrollY setelah wheel: 0
Escape        open=false fokus=button:Hapus proyek
buka lagi     open=true
klik backdrop open=false fokus=button:Hapus proyek
```

Yang bisa dibaca dari sini:

- **Fokus tidak pernah sampai ke tombol dan tautan di belakang.** Setelah tombol terakhir, fokus
  sempat ke `body` (di browser sungguhan: ke address bar), lalu kembali ke dalam dialog. Ini
  perilaku standar `showModal()`: pengguna tetap bisa keluar ke UI browser, tapi tidak ke konten
  di belakang dialog.
- **Pohon aksesibilitas Chromium hanya berisi dialog** (diambil lewat CDP
  `Accessibility.getFullAXTree`). Menariknya, `ariaSnapshot` Playwright masih menampilkan tombol dan
  tautan di belakang, karena Playwright menghitung pohonnya sendiri. Alat uji tidak selalu melihat
  hal yang sama dengan pembaca layar.
- **Klik ke tautan di belakang mengenai `<dialog>`**, bukan tautannya, dan halaman tidak ter-scroll.
- **Escape dan klik backdrop menutup dialog** dan fokus kembali ke tombol "Hapus proyek".

### Keputusan desain

- **Selalu controlled.** Dialog hampir selalu dibuka oleh sesuatu di luar dirinya (tombol,
  respons API), jadi state-nya memang milik komponen induk.
- **Tidak ada `DialogTrigger`.** Tombol pembuka adalah `<button>` biasa milikmu. Fokus kembali ke
  elemen mana pun yang terfokus saat dialog dibuka.
- **Hanya dialog modal.** Dialog non-modal (`show()`) jarang dibutuhkan dan punya aturan fokus yang
  berbeda.

## Combobox

Input teks dengan daftar saran, sesuai pola
[APG Editable Combobox With List Autocomplete](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/).
Komponen ini **tidak memfilter sendiri**: kamu memegang teks input dan merender opsi yang cocok,
jadi filter lokal, fuzzy search, dan request ke server diperlakukan sama.

```tsx
import { Combobox, ComboboxInput, ComboboxLabel, ComboboxListbox, ComboboxOption } from "@chalidade/ui";

const [text, setText] = useState("");
const [kota, setKota] = useState<string | null>(null);
const cocok = KOTA.filter((k) => k.nama.toLowerCase().includes(text.toLowerCase()));

<Combobox inputValue={text} onInputValueChange={setText} value={kota} onValueChange={setKota}>
  <ComboboxLabel>Kota</ComboboxLabel>
  <ComboboxInput />
  <ComboboxListbox>
    {cocok.map((k) => (
      <ComboboxOption key={k.id} value={k.id} disabled={k.tutup}>{k.nama}</ComboboxOption>
    ))}
  </ComboboxListbox>
</Combobox>
```

| Prop | Default | Arti |
| --- | --- | --- |
| `value` / `onValueChange` | | opsi terpilih (controlled), `null` kalau belum ada |
| `defaultValue` | `null` | opsi terpilih pertama kali (uncontrolled) |
| `inputValue` / `onInputValueChange` | | teks di input, dipakai untuk memfilter |
| `defaultInputValue` | `""` | teks awal (uncontrolled), biasanya label dari `defaultValue` |
| `ComboboxOption` `value`, `label`, `disabled` | | `label` adalah teks yang masuk ke input saat dipilih (default: teks isi opsi) |

| Tombol | Perilaku |
| --- | --- |
| mengetik | membuka daftar tanpa opsi aktif (pemilihan manual) |
| <kbd>↓</kbd> / <kbd>↑</kbd> | membuka daftar, lalu opsi berikutnya / sebelumnya, berputar, melewati yang disabled |
| <kbd>Alt</kbd>+<kbd>↓</kbd> / <kbd>Alt</kbd>+<kbd>↑</kbd> | membuka tanpa mengaktifkan opsi / menutup |
| <kbd>Enter</kbd> | memilih opsi aktif. Tanpa opsi aktif, Enter tetap mengirim form seperti biasa |
| <kbd>Escape</kbd> | menutup daftar dan mengembalikan teks; kalau sudah tertutup, mengosongkan |
| <kbd>Tab</kbd> / blur | menutup daftar dan mengembalikan teks ke pilihan terakhir |

Styling: `[role="option"][data-active]` untuk opsi aktif, `[data-state="selected"]` untuk yang
terpilih, `[data-disabled]`, dan `data-state="open" | "closed"` di input dan listbox.

### Eksperimen: keyboard dan pohon aksesibilitas di Chromium

Daftar enam kota (Bekasi disabled), difilter dengan `includes`, di Chromium lewat Playwright:

```text
Tab            fokus=combobox teks="" expanded=false aktif=- dipilih=- submit=0
ketik b        fokus=combobox teks="b" expanded=true aktif=- dipilih=- submit=0
  opsi: Bandung,Bekasi,Bogor,Surabaya
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Bandung dipilih=- submit=0
  AX: combobox "Kota" expanded=true autocomplete=list activedescendant=option "Bandung" | listbox "Kota"
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Bogor dipilih=- submit=0
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Surabaya dipilih=- submit=0
Enter          fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=0
Enter lagi     fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
ketik sem      fokus=combobox teks="sem" expanded=true aktif=- dipilih=surabaya submit=1
Escape         fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
Escape lagi    fokus=combobox teks="" expanded=false aktif=- dipilih=- submit=1
klik Surabaya  fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
```

Yang bisa dibaca dari sini:

- **Fokus DOM tidak pernah meninggalkan input** (`fokus=combobox` di setiap baris). Opsi "aktif"
  hanya ditunjuk lewat `aria-activedescendant`, dan pohon aksesibilitas Chromium mengikutinya
  sampai ke `option "Bandung"`. Itulah yang dibacakan pembaca layar.
- **Bekasi dilewati** karena disabled, dan "Surabaya" ikut karena filternya `includes`, bukan
  `startsWith`. Filter sepenuhnya milikmu.
- **Enter pertama memilih, Enter kedua mengirim form.** Tanpa `preventDefault()` saat memilih,
  memilih kota dengan Enter langsung mengirim form, salah satu bug combobox yang paling sering.
- **Escape dua tahap**: pertama mengembalikan teks "sem" ke pilihan terakhir, kedua mengosongkan.

Ukuran contoh ini (Combobox + React 19, minified): gzip 70.845 byte.

### Keputusan desain

- **Pilihan harus dari daftar.** Teks yang tidak berakhir dengan memilih opsi dikembalikan ke
  label pilihan terakhir saat blur atau Escape. Combobox yang menerima teks bebas punya aturan
  berbeda dan bisa ditambahkan sebagai opsi nanti.
- **Urutan opsi dibaca dari DOM** saat tombol ditekan, bukan dari daftar yang didaftarkan lewat
  context. Opsi yang datang dari request async langsung ikut tanpa langkah tambahan.
- **`mousedown` pada opsi di-`preventDefault()`** supaya input tidak blur sebelum klik tercatat.

## Menu

Tombol yang membuka daftar **aksi**, sesuai pola [APG Menu Button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/).
Untuk daftar tautan navigasi, pakai `<nav>` dan `<a>` biasa: `role="menu"` mengubah cara pembaca
layar dan keyboard bekerja, dan tidak cocok untuk navigasi situs.

```tsx
import { Menu, MenuButton, MenuItem, MenuList } from "@chalidade/ui";

<Menu>
  <MenuButton>Aksi</MenuButton>
  <MenuList>
    <MenuItem onSelect={ubahNama}>Ubah nama</MenuItem>
    <MenuItem disabled>Arsipkan</MenuItem>
    <MenuItem onSelect={hapus}>Hapus</MenuItem>
  </MenuList>
</Menu>
```

| Prop | Default | Arti |
| --- | --- | --- |
| `Menu` `open` / `onOpenChange` / `defaultOpen` | `false` | biasanya tidak perlu: Menu mengatur dirinya sendiri |
| `MenuItem` `onSelect(event)` | | klik, Enter, atau Spasi. `event.preventDefault()` membuat menu tetap terbuka (misalnya untuk item centang) |
| `MenuItem` `disabled` | `false` | tetap bisa difokus supaya pengguna tahu item itu ada, tapi tidak bisa dipilih |

| Tombol | Perilaku |
| --- | --- |
| <kbd>Enter</kbd> / <kbd>Spasi</kbd> / <kbd>↓</kbd> di tombol | membuka dan memfokus item pertama |
| <kbd>↑</kbd> di tombol | membuka dan memfokus item terakhir |
| <kbd>↓</kbd> / <kbd>↑</kbd> / <kbd>Home</kbd> / <kbd>End</kbd> | pindah item, berputar di ujung |
| huruf | item berikutnya yang diawali huruf itu (type-ahead) |
| <kbd>Enter</kbd> / <kbd>Spasi</kbd> di item | memilih, menutup, fokus kembali ke tombol |
| <kbd>Escape</kbd> | menutup, fokus kembali ke tombol |
| <kbd>Tab</kbd> / klik di luar | menutup, fokus lanjut ke tempat yang dituju |

Styling: `[role="menu"]`, `[role="menuitem"]:focus` untuk item yang sedang ditunjuk (hover juga
memindah fokus), `[data-disabled]`, dan `data-state="open" | "closed"` di tombol dan menu.

### Combobox atau Menu?

Keduanya membuka daftar, tapi fokusnya berbeda. Di **Combobox**, fokus tetap di input karena
pengguna masih mengetik, dan opsi aktif ditunjuk lewat `aria-activedescendant`. Di **Menu**, tidak
ada yang diketik, jadi fokus DOM benar-benar pindah ke item (roving focus). Akibatnya, menu harus
mengembalikan fokus ke tombol sendiri saat ditutup dengan Escape atau saat item dipilih.

### Eksperimen: keyboard dan pohon aksesibilitas di Chromium

Menu "Aksi" dengan empat item (Arsipkan disabled), lalu tombol "Sesudah", di Chromium lewat
Playwright:

```text
Tab              fokus=button:Aksi expanded=false dipilih=-
Enter            fokus=menuitem:Ubah nama expanded=true dipilih=-
  AX: menu "Aksi" → Ubah nama, Arsipkan [disabled], Duplikat, Hapus
ArrowDown        fokus=menuitem:Arsipkan expanded=true dipilih=-
Enter (disabled) fokus=menuitem:Arsipkan expanded=true dipilih=-
h                fokus=menuitem:Hapus expanded=true dipilih=-
Spasi            fokus=button:Aksi expanded=false dipilih=Hapus
Spasi (tombol)   fokus=menuitem:Ubah nama expanded=true dipilih=Hapus
d                fokus=menuitem:Duplikat expanded=true dipilih=Hapus
Escape           fokus=button:Aksi expanded=false dipilih=Hapus
ArrowUp          fokus=menuitem:Hapus expanded=true dipilih=Hapus
Tab              fokus=button:Sesudah expanded=false dipilih=Hapus
klik luar        fokus=button:Sesudah expanded=false dipilih=Hapus
```

Yang bisa dibaca dari sini:

- **Menu diberi nama oleh tombolnya** (`menu "Aksi"`), dan item disabled tetap ada di pohon
  aksesibilitas dengan status `disabled`. Pengguna pembaca layar tahu aksi itu ada, hanya sedang
  tidak tersedia.
- **Enter pada item disabled tidak melakukan apa-apa**, menu tetap terbuka.
- **Type-ahead**: `h` dari "Arsipkan" langsung ke "Hapus", `d` dari "Ubah nama" ke "Duplikat".
- **Escape dan pilih item mengembalikan fokus ke tombol**, sedangkan Tab dan klik di luar tidak
  menarik fokus kembali.

Ukuran contoh ini (Menu + React 19, minified): gzip 70.483 byte.

## Konsep terkait

[02 HTML](/roadmap/02-html) (semantik, ARIA, keyboard),
[07 Framework](/roadmap/07-framework) (compound components, controlled vs uncontrolled), dan
[deep dive Design system](/deep-dives/design-system) (headless vs styled).

## Belajar dari source-nya

Latihan yang disarankan: baca
[`Tabs.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Tabs.tsx),
lalu jawab sebelum melihat test-nya. Kenapa tab yang aktif, bukan tab pertama, yang mendapat
`tabIndex=0`? Apa yang rusak kalau `Tab` dirender sebagai `<div role="tab">`, bukan `<button>`?
Tambahkan dukungan `dir="rtl"`, lalu tulis test-nya. Untuk
[`Dialog.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Dialog.tsx):
kenapa event `cancel` di-`preventDefault()`? Apa yang terjadi kalau tombol pemicu sudah hilang dari
DOM saat dialog ditutup? Untuk
[`Combobox.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Combobox.tsx):
kenapa fokus tetap di input dan opsi ditunjuk lewat `aria-activedescendant`, bukan difokus
langsung? Apa yang rusak kalau `mousedown` pada opsi tidak di-`preventDefault()`? Untuk
[`Menu.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Menu.tsx):
kenapa item tujuan fokus disimpan di ref dan baru difokus di `useEffect`, bukan langsung saat
tombol ditekan? Tambahkan `MenuItemCheckbox` (`role="menuitemcheckbox"`) lengkap dengan test-nya.
