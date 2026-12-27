# Deep Dive: Type System TypeScript, Structural Typing, Erasure, dan Celah Soundness

> Terkait: [12 TypeScript](../roadmap/12-typescript.md), [04 JavaScript](../roadmap/04-javascript.md).
> Deep dive lain: [Cara kerja V8](v8.md), [Module bundler dari nol](module-bundler.md)

## Pertanyaan pembuka

Kalau kode sudah lolos `tsc --strict`, apakah ia aman dari `TypeError` saat jalan? Kenapa objek
dari class `Vec` boleh dipakai di tempat yang meminta `Point`, padahal keduanya tidak saling kenal?
Kenapa `{ x: 1, y: 2, z: 3 }` ditolak kalau ditulis langsung, tapi diterima kalau lewat variabel?
Kenapa Node 22 bisa menjalankan file `.ts` tanpa compiler, kecuali file yang memakai `enum`? Dan
kenapa `tsc` di sebuah paket berisi 1.584 baris kode harus membaca lebih dari 100 ribu baris lain?

## Model mental

TypeScript adalah **dua program yang kebetulan ditulis di file yang sama**:

1. **Program tipe** yang dijalankan oleh type checker saat compile. Ia membuktikan klaim tentang
   bentuk data, lalu selesai.
2. **Program JavaScript** yang tersisa setelah semua anotasi tipe **dihapus** (*type erasure*). Inilah
   yang dijalankan browser atau Node. Di program ini tidak ada `interface`, tidak ada generic, dan
   tidak ada pemeriksaan tipe sama sekali.

```text
  kode .ts ──► type checker ──► error / tidak ada error        (hanya saat compile)
      │
      └──► hapus tipe ──► kode .js ──► runtime                  (tidak tahu tipe apa pun)
```

Tiga konsekuensi dari model ini:

- **Tipe mendeskripsikan bentuk, bukan asal-usul.** Dua tipe dengan bentuk yang sama bisa saling
  dipakai (*structural typing*), karena di runtime memang tidak ada nama tipe untuk dibandingkan.
- **Checker sengaja tidak sepenuhnya *sound*.** Tujuan desain TypeScript secara eksplisit
  menyebut "sistem tipe yang sound atau terbukti benar" sebagai **non-goal**. Ada celah yang dibiarkan
  demi kenyamanan dan kompatibilitas dengan pola JavaScript yang umum.
- **Data dari luar program (JSON, `localStorage`, respons API) tidak pernah diperiksa oleh tipe.**
  Anotasi pada data seperti itu hanyalah janji.

## Mekanisme detail

### 1. Type erasure dan sintaks yang tidak bisa dihapus

Sebagian besar sintaks TypeScript bisa dihapus begitu saja: anotasi, `interface`, `type`, generic,
`as`, `satisfies`. Sebagian kecil menghasilkan kode runtime: `enum`, `namespace` yang berisi nilai,
dan *parameter properties* di constructor (`constructor(public x: number)`). Sintaks ini
mengharuskan transformasi, bukan sekadar penghapusan.

Perbedaan ini sekarang penting secara praktis. Node 22 bisa menjalankan `.ts` dengan
`--experimental-strip-types` (aktif tanpa flag sejak Node 23.6), dan mode itu hanya **menghapus**
tipe. Sintaks yang butuh transformasi ditolak. TypeScript 5.8 menambahkan opsi
`erasableSyntaxOnly` supaya `tsc` memberi error untuk sintaks seperti itu sejak awal.

### 2. Structural typing

Sebuah nilai boleh di-assign ke tipe `T` kalau **bentuknya** memenuhi `T`: semua properti yang
diminta ada dengan tipe yang cocok. Properti tambahan tidak masalah. Nama tipe, class asal, atau
`implements` tidak diperhitungkan.

Satu pengecualian: **excess property check**. Saat object literal yang baru ditulis (*fresh*)
langsung di-assign ke tipe tertentu, properti yang tidak dikenal dianggap salah ketik dan ditolak.
Begitu objek itu disimpan di variabel dulu, ia tidak lagi fresh, dan aturan struktural biasa berlaku.

Kalau kamu butuh tipe *nominal* (misalnya `UserId` dan `OrderId` yang sama-sama `number` tapi tidak
boleh tertukar), polanya adalah **branded type**: intersection dengan properti palsu yang hanya ada
di level tipe.

### 3. Celah soundness yang disengaja

Beberapa celah yang paling sering mengenai kode front-end:

- **Akses index.** `arr[i]` bertipe `T`, bukan `T | undefined`, kecuali dengan
  `noUncheckedIndexedAccess` (opsi ini tidak termasuk dalam `strict`).
- **Array kovarian.** `Cat[]` boleh dipakai sebagai `Animal[]`, lalu `push` hewan lain ke dalamnya.
  Ini tidak sound karena array bisa ditulis, tapi dibiarkan karena pola ini sangat umum di JavaScript.
- **Method bivariance.** `strictFunctionTypes` membuat parameter pada properti bertipe fungsi
  (`handle: (e: Event) => void`) diperiksa secara kontravarian. Tapi parameter pada **sintaks method**
  (`handle(e: Event): void`) tetap bivarian, demi kompatibilitas dengan tipe DOM dan library lama.
- **`any`, `as`, dan `JSON.parse`.** `JSON.parse` mengembalikan `any`, dan `as` adalah perintah
  kepada checker untuk percaya. Validasi runtime (misalnya dengan Zod atau pemeriksaan manual)
  adalah satu-satunya cara menutup celah ini.

### 4. Komputasi di level tipe punya batas

Conditional type, `infer`, mapped type, dan template literal type membuat sistem tipe TypeScript
cukup kuat untuk komputasi. Rekursi di level tipe dibatasi supaya checker tidak berjalan
selamanya. Sejak TypeScript 4.5, conditional type yang **ekor-rekursif** (hasil rekursinya langsung
dikembalikan tanpa dibungkus) dioptimalkan dan bisa berjalan sekitar seribu level. Rekursi yang
membungkus hasilnya kena batas jauh lebih cepat, dengan error TS2589 "Type instantiation is
excessively deep and possibly infinite".

### 5. Biaya type checker

Checker tidak hanya memeriksa kodemu. Ia membaca semua file deklarasi (`.d.ts`) yang terjangkau:
`lib.dom.d.ts`, tipe React, tipe dari setiap dependency. `skipLibCheck: true` melewatkan
**pemeriksaan** isi file `.d.ts` (tipe di dalamnya tetap dipakai), dan itu sering menjadi
penghematan terbesar. Untuk monorepo besar, project references dan `isolatedDeclarations` membagi
pekerjaan supaya tidak semua paket diperiksa ulang setiap kali.

## Eksperimen

TypeScript 5.9.3 dan Node 22.23 di Linux. Semua output adalah hasil asli. Konfigurasi dasarnya
`strict: true`, `target: es2022`, dan `skipLibCheck: true`.

**1. Yang tersisa setelah compile.**

```ts
interface User { id: number; name: string }
type Id = User["id"];
function greet(user: User, times: Id = 1): string {
  return `halo ${user.name}`.repeat(times);
}
enum Role { Admin, Guest }
export { greet, Role };
```

`tsc` menghasilkan:

```js
function greet(user, times = 1) {
    return `halo ${user.name}`.repeat(times);
}
var Role;
(function (Role) {
    Role[Role["Admin"] = 0] = "Admin";
    Role[Role["Guest"] = 1] = "Guest";
})(Role || (Role = {}));
export { greet, Role };
```

Dan `node --experimental-strip-types` pada file yang sama:

```text
enum Role { Admin, Guest }
SyntaxError [ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX]: TypeScript enum is not supported in strip-only mode
```

`interface`, `type`, dan semua anotasi hilang tanpa bekas. `enum` berubah menjadi kode runtime
(objek dengan pemetaan dua arah), dan karena itu Node menolaknya dalam mode strip-only. File yang
sama tanpa `enum` dijalankan Node 22 langsung, tanpa compiler.

**2. Structural typing, excess property check, dan branded type.**

```ts
interface Point { x: number; y: number }
class Vec { constructor(public x: number, public y: number, public label = "v") {} }
const p: Point = new Vec(1, 2);                 // ok: bentuknya cocok
const raw = { x: 1, y: 2, z: 3 };
const q: Point = raw;                          // ok: variabel, bukan literal baru
const r: Point = { x: 1, y: 2, z: 3 };          // error: excess property check
type UserId = number & { readonly __brand: "UserId" };
type OrderId = number & { readonly __brand: "OrderId" };
declare function loadOrder(id: OrderId): void;
const uid = 7 as UserId;
loadOrder(uid);                                 // error: brand berbeda
loadOrder(7);                                   // error: number biasa
```

```text
structural.ts(6,32): error TS2353: Object literal may only specify known properties, and 'z' does not exist in type 'Point'.
structural.ts(11,11): error TS2345: Argument of type 'UserId' is not assignable to parameter of type 'OrderId'.
structural.ts(12,11): error TS2345: Argument of type 'number' is not assignable to parameter of type 'OrderId'.
```

`Vec` tidak pernah menyebut `Point`, tapi diterima. Objek `{ x, y, z }` yang sama diterima lewat
variabel (baris 5) dan ditolak sebagai literal (baris 6). Branded type membuat dua `number` tidak
bisa tertukar, padahal di runtime keduanya tetap angka biasa.

**3. Lolos `strict`, tetap crash.**

```ts
const scores: number[] = [10, 20];
const third: number = scores[2];                       // tipe number, nilai undefined
third.toFixed(1);

const cats: { meow(): void }[] = [];
const animals: object[] = cats;                         // array kovarian
animals.push({});
cats[0].meow();

const data = JSON.parse('{"age":"30"}') as { age: number };
data.age + 1;                                           // "301", bukan 31

type Handler = { handle(e: MouseEvent | KeyboardEvent): void };
const h: Handler = { handle(e: MouseEvent) { e.clientX.toFixed(0); } };  // method bivariance
h.handle({ key: "a" } as KeyboardEvent);
```

```text
tsc --strict: 0 error
1. undefined → Cannot read properties of undefined (reading 'toFixed')
2. cats[0].meow is not a function
3. 301
4. Cannot read properties of undefined (reading 'toFixed')
-- dengan noUncheckedIndexedAccess
unsound.ts(2,7): error TS2322: Type 'number | undefined' is not assignable to type 'number'.
unsound.ts(8,7): error TS2532: Object is possibly 'undefined'.
```

(Kode sebenarnya membungkus setiap baris dengan `try/catch` dan `console.log` supaya keempat
hasilnya tercetak.) Empat bug runtime, nol error dari checker. `noUncheckedIndexedAccess`
menangkap dua di antaranya; dua sisanya (JSON tanpa validasi dan method bivariance) tidak tertangkap
oleh opsi compiler apa pun.

**4. Batas rekursi di level tipe.**

```ts
// Ekor-rekursif: hasil rekursi langsung dikembalikan.
type Tuple<N extends number, Acc extends unknown[] = []> =
  Acc["length"] extends N ? Acc : Tuple<N, [...Acc, 0]>;
// Bukan ekor-rekursif: hasil rekursi dibungkus lagi.
type TupleNaive<N extends number, Acc extends unknown[] = []> =
  Acc["length"] extends N ? Acc : [0, ...TupleNaive<N, [...Acc, 0]>];

type A = Tuple<999>["length"];        // 999
type B = TupleNaive<40>["length"];    // 80
type C = TupleNaive<100>["length"];
```

```text
deep.ts(10,10): error TS2589: Type instantiation is excessively deep and possibly infinite.
```

Versi ekor-rekursif menghitung sampai 999 tanpa masalah. Versi yang membungkus hasilnya masih
bekerja untuk 40, tapi gagal di 100. Cara menulis rekursi menentukan seberapa jauh checker mau ikut.

**5. Apa yang sebenarnya diperiksa `tsc`.**

`tsc --noEmit --extendedDiagnostics` pada paket `@chalidade/ui` di repo ini:

```text
Files:                         283
Lines of Definitions:       108594
Lines of TypeScript:          1584
Types:                       12578
Instantiations:              45172
Check time:                  0.81s
```

Dan waktunya dengan `skipLibCheck` dinyalakan dan dimatikan, tiga kali masing-masing:

```text
Check time: 0.75s Total time: 1.64s  skipLibCheck=true
Check time: 0.74s Total time: 1.59s  skipLibCheck=true
Check time: 0.95s Total time: 1.89s  skipLibCheck=true
Check time: 3.66s Total time: 4.51s  skipLibCheck=false
Check time: 3.36s Total time: 4.26s  skipLibCheck=false
Check time: 3.74s Total time: 4.68s  skipLibCheck=false
```

Kode yang ditulis sendiri hanya 1.584 baris, sedangkan definisi yang ikut dibaca hampir 70 kali
lebih banyak (DOM, React, dan lainnya). Mematikan `skipLibCheck` membuat waktu pemeriksaan sekitar
4–5 kali lebih lama, padahal tidak ada satu pun baris kodemu yang berubah.

## Implikasi praktis

- **Validasi semua data dari luar program di runtime.** Tipe pada hasil `fetch`, `JSON.parse`, atau
  `localStorage` hanyalah janji. Parse dengan skema (Zod, Valibot, atau fungsi type guard manual).
- **Nyalakan `noUncheckedIndexedAccess`** di proyek baru. Repo ini memakainya di
  `tsconfig.base.json`. Biayanya beberapa `?.` dan pengecekan tambahan; manfaatnya, crash seperti
  eksperimen 3 ditangkap saat compile.
- **Tulis callback di tipe sebagai properti fungsi, bukan method,** supaya `strictFunctionTypes`
  berlaku: `onSelect: (value: string) => void`, bukan `onSelect(value: string): void`.
- **Pakai branded type untuk ID dan satuan** yang sama-sama `string` atau `number` tapi tidak boleh
  tertukar.
- **Hindari sintaks yang tidak bisa dihapus** (`enum`, `namespace` berisi nilai, parameter
  properties) kalau kode akan dijalankan dengan type stripping. Ganti `enum` dengan objek `as const`
  dan union literal, dan pertimbangkan `erasableSyntaxOnly`.
- **Ukur sebelum mengoptimalkan type checking.** `--extendedDiagnostics` menunjukkan di mana
  waktunya habis, dan `skipLibCheck` biasanya menjadi langkah pertama yang paling besar dampaknya.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Jawaban diuji dengan `tsc` 5.9.3
(`--strict --lib es2022,dom`) dan Node 22.

1. Baris mana yang error, dan kenapa hanya satu?
   ```ts
   interface Point { x: number; y: number }
   const p1: Point = { x: 1, y: 2, z: 3 };
   const o = { x: 1, y: 2, z: 3 };
   const p2: Point = o;
   ```
2. Kode ini lolos `tsc --strict`. Apa yang terjadi saat dijalankan, dan opsi apa yang membuat
   checker menangkapnya?
   ```ts
   const arr: number[] = [];
   const n = arr[0];
   n.toFixed();
   ```
3. Mana yang ditolak checker, dan kenapa hasilnya berbeda padahal fungsinya sama?
   ```ts
   interface WithMethod { handle(e: Event): void }
   interface WithProp { handle: (e: Event) => void }
   const m: WithMethod = { handle(e: MouseEvent) { e.clientX; } };
   const q: WithProp = { handle: (e: MouseEvent) => { e.clientX; } };
   ```
4. File `color.ts` berisi `enum Color { Red, Green }` lalu `console.log(Color.Green)`. Apa yang
   terjadi saat dijalankan dengan `node --experimental-strip-types color.ts`? Opsi `tsc` apa yang
   menangkap masalah ini lebih awal?
5. Dengan `type UserId = number & { readonly __brand: "UserId" }` dan
   `function getUser(id: UserId)`, apakah `getUser(42)` lolos? Apa nilai `typeof id` di dalam
   `getUser` saat runtime?

::: details Jawaban
1. **Hanya `p1` yang error** (`TS2353: Object literal may only specify known properties, and 'z'
   does not exist in type 'Point'`). Object literal yang langsung di-assign masih *fresh*, jadi
   excess property check berlaku. `o` sudah disimpan di variabel, jadi aturan struktural biasa yang
   dipakai: properti tambahan `z` tidak masalah.
2. **Runtime melempar `TypeError: Cannot read properties of undefined (reading 'toFixed')`.**
   Tanpa opsi tambahan, `arr[0]` bertipe `number`, bukan `number | undefined`. Dengan
   `noUncheckedIndexedAccess`, checker memberi `TS18048: 'n' is possibly 'undefined'`. Opsi ini
   tidak termasuk dalam `strict`, jadi harus diaktifkan sendiri.
3. **Hanya `q` yang ditolak** (`TS2322: Type '(e: MouseEvent) => void' is not assignable to type
   '(e: Event) => void'`). Pada properti bertipe fungsi, `strictFunctionTypes` memeriksa parameter
   secara kontravarian: handler yang hanya menerima `MouseEvent` tidak aman dipanggil dengan `Event`
   sembarang. Pada sintaks method, parameter tetap bivarian, jadi `m` lolos walaupun sama tidak
   amannya.
4. **Node menolak file itu** dengan `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX: TypeScript enum is not
   supported in strip-only mode`. `enum` menghasilkan objek runtime, jadi tidak bisa sekadar
   dihapus. `tsc --erasableSyntaxOnly` memberi `TS1294: This syntax is not allowed when
   'erasableSyntaxOnly' is enabled`. Ganti dengan objek `as const` plus union tipe.
5. **`getUser(42)` ditolak** (`TS2345: Argument of type 'number' is not assignable to parameter of
   type 'UserId'`), sedangkan `getUser(42 as UserId)` lolos. Saat runtime, `typeof id` tetap
   `"number"`: properti `__brand` hanya ada di level tipe dan hilang setelah type erasure. Karena
   itu cast ke branded type sebaiknya hanya ada di satu fungsi yang benar-benar memvalidasi nilai.
:::

## Sumber primer

- [TypeScript Design Goals](https://github.com/microsoft/TypeScript/wiki/TypeScript-Design-Goals)
  (termasuk non-goal soal soundness)
- [TypeScript Handbook: Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html)
- [TSConfig: `strictFunctionTypes`](https://www.typescriptlang.org/tsconfig/#strictFunctionTypes),
  [`noUncheckedIndexedAccess`](https://www.typescriptlang.org/tsconfig/#noUncheckedIndexedAccess),
  [`skipLibCheck`](https://www.typescriptlang.org/tsconfig/#skipLibCheck), dan
  [`erasableSyntaxOnly`](https://www.typescriptlang.org/tsconfig/#erasableSyntaxOnly)
- [TypeScript 4.5 release notes: tail-recursion elimination on conditional types](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-5.html)
- [Node.js: Modules: TypeScript (type stripping)](https://nodejs.org/api/typescript.html)
- [TypeScript wiki: Performance](https://github.com/microsoft/TypeScript/wiki/Performance)
