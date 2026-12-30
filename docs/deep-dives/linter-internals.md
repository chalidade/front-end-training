# Deep Dive: Linter dan Formatter dari Dalam, AST, Visitor, dan Autofix

> Terkait: [10 Linters & Formatters](../roadmap/10-linters-formatters.md), [12 TypeScript](../roadmap/12-typescript.md).
> Deep dive lain: [Module bundler dari nol](module-bundler.md), [Type system TypeScript](typescript-type-system.md)

## Pertanyaan pembuka

Bagaimana ESLint tahu bahwa `console` di satu file adalah objek global, tapi di file lain adalah
variabel lokal dengan nama sama? Kalau dua rule saling memperbaiki ke arah berlawanan, apakah
`eslint --fix` berputar selamanya? Kenapa Prettier bisa memformat ulang kode yang sudah rapi tanpa
mengubah apa pun? Dan kalau lint terasa lambat, apakah angka di `TIMING=1` bisa dipercaya untuk
menunjuk rule yang salah?

## Model mental

**Linter dan formatter sama-sama bekerja di atas AST (abstract syntax tree), tapi dengan arah
berlawanan.** Linter membaca AST untuk menemukan pola, lalu (kalau bisa) menambal **teks** sumber.
Formatter membuang hampir semua informasi gaya dari teks asli, lalu **mencetak ulang** seluruh file
dari AST.

```text
                 ┌───────────── ESLint ──────────────┐
  source text ─► │ parse ─► AST + scope ─► traverse  │ ─► laporan + fix (rentang teks → teks baru)
                 │            rule visitor dipanggil │        └─► terapkan, lalu lint ulang (≤ 10 kali)
                 └───────────────────────────────────┘
                 ┌──────────── Prettier ─────────────┐
  source text ─► │ parse ─► AST ─► doc (group, line, │ ─► teks baru, bentuknya ditentukan printWidth
                 │                  indent) ─► print │
                 └───────────────────────────────────┘
```

Tiga konsekuensi:

1. **Rule ESLint tidak membaca teks, melainkan node.** Ia mendaftarkan fungsi untuk jenis node
   tertentu (visitor), dan ESLint memanggilnya saat menelusuri tree. Pertanyaan seperti "variabel
   ini merujuk ke mana" dijawab oleh analisis scope, bukan oleh pencarian string.
2. **Autofix adalah penggantian teks pada rentang tertentu**, lalu file di-lint ulang. Karena itu
   urutan dan interaksi antar-rule penting.
3. **Prettier idempoten karena tidak menambal.** Ia menghasilkan output dari AST saja, jadi input
   yang AST-nya sama selalu menghasilkan output yang sama.

## Mekanisme detail

### 1. Parsing ke ESTree

ESLint memakai parser `espree` secara default. Parser lain (misalnya `@typescript-eslint/parser`)
boleh dipakai selama menghasilkan AST dengan format **ESTree** yang sama. Setiap node punya `type`
(`CallExpression`, `Identifier`, dan seterusnya), anak-anaknya, dan `range` (posisi awal dan akhir di
teks). `range` inilah yang dipakai autofix untuk tahu bagian teks mana yang diganti.

### 2. Traversal dan visitor

ESLint menelusuri tree secara depth-first. Setiap rule mengembalikan objek berisi fungsi dengan kunci
nama node (`Identifier`), nama node plus `:exit` (dipanggil saat keluar dari node), atau **selector**
mirip CSS seperti `CallExpression[callee.object.name='console']`. Semua rule yang aktif berbagi satu
traversal, jadi menambah rule tidak menambah jumlah penelusuran tree.

### 3. Analisis scope

Sebelum traversal, `eslint-scope` membangun daftar scope (global, module, function, block) beserta
setiap deklarasi dan referensi. Dari dalam rule, `context.sourceCode.getScope(node)` mengembalikan
scope di posisi node itu. Setiap referensi punya `resolved`: variabel yang dirujuk, atau `null` kalau
tidak ditemukan dideklarasikan di file (artinya global). Rule seperti `no-undef` dan
`no-unused-vars` sepenuhnya dibangun di atas data ini.

### 4. Autofix dan batas pass

Fix adalah objek `{ range, text }`. ESLint mengumpulkan fix dari semua rule, membuang yang rentangnya
saling tumpang tindih, menerapkan sisanya, lalu menjalankan lint ulang pada hasilnya. Proses ini
diulang sampai tidak ada fix lagi atau sudah 10 kali. Kalau output sebuah pass sama dengan output
pass sebelumnya, ESLint versi baru mendeteksi fix yang berputar, berhenti, dan mengeluarkan
peringatan `ESLintCircularFixesWarning`.

### 5. Doc printer Prettier

Prettier mengubah AST menjadi struktur perantara bernama *doc*: potongan teks yang dibungkus perintah
seperti `group`, `indent`, `line`, dan `softline`. Printer mencoba mencetak setiap `group` dalam satu
baris. Kalau tidak muat dalam `printWidth`, `line` di dalam group itu berubah menjadi baris baru.
Hampir semua gaya dari kode asli dibuang, kecuali hal yang sengaja dipertahankan seperti baris
kosong antar-statement dan isi komentar.

### 6. Membaca `TIMING`

`TIMING=1 eslint` menjumlahkan waktu yang dihabiskan di dalam visitor setiap rule. Kalau beberapa rule
berbagi hasil analisis yang di-cache, misalnya rule `react-hooks` versi baru yang dibangun di atas
analisis React Compiler, rule pertama yang memicu analisis itu akan tercatat membayar seluruh
biayanya.

## Eksperimen

Semua eksperimen memakai ESLint 10.14, espree 11.2, dan Prettier 2.8 yang sudah terpasang di repo ini,
lewat API `Linter` dan `prettier.format` di Node 22.

### AST dari satu baris kode

```js
const total = items.map(x => x.price).reduce((a, b) => a + b, 0)
console.log(total)
```

```text
Program [0,84]
  VariableDeclaration [0,64]
    VariableDeclarator [6,64]
      Identifier (total) [6,11]
      CallExpression [14,64]
        MemberExpression [14,44]
          CallExpression [14,37]
            MemberExpression [14,23]
              Identifier (items) [14,19]
              Identifier (map) [20,23]
            ArrowFunctionExpression [24,36]
  ... total 29 nodes
```

Dua baris kode menghasilkan 29 node. `.reduce(...)` adalah `CallExpression` terluar, dan `.map(...)`
ada di dalam `callee`-nya. Urutan baca manusia (kiri ke kanan) berbeda dengan struktur tree (dari
luar ke dalam).

### Custom rule dengan selector, scope, dan fix

```js
const noConsoleLog = {
  meta: { type: "suggestion", fixable: "code", messages: { avoid: "Hindari console.log; pakai logger." } },
  create(context) {
    return {
      "CallExpression[callee.object.name='console'][callee.property.name='log']"(node) {
        const scope = context.sourceCode.getScope(node);
        const ref = scope.references.find((r) => r.identifier.name === "console");
        if (ref.resolved) return; // console lokal, bukan global
        context.report({ node, messageId: "avoid", fix: (f) => f.replaceText(node.callee, "logger.info") });
      },
    };
  },
};
```

```text
== lint messages
  1:65 semi: Missing semicolon. (fixable)
  2:1 demo/no-console-log: Hindari console.log; pakai logger. (fixable)
  2:19 semi: Missing semicolon. (fixable)
== rule trace
  selector hit at line 2
    console resolved to: global (unresolved)
== shadowed console  (const console = { log() {} }; console.log(1);)
  messages: 0 | selector hit at line 2 / console resolved to: local variable
== verifyAndFix: fixed=true remaining=0
const total = items.map(x => x.price).reduce((a, b) => a + b, 0);
logger.info(total);
```

Selector cocok di kedua kasus, tapi data scope membedakannya. Di file kedua, `console` adalah
variabel lokal, sehingga rule tidak melapor. Pencarian teks `console.log` tidak bisa membuat
perbedaan ini.

### Dua rule yang saling membatalkan fix

Rule A mengubah literal `"a"` menjadi `"b"`, dan rule B mengubah `"b"` kembali menjadi `"a"`.

```text
== conflicting fixes: lint passes=3 output="x = \"a\";\n" remaining=1
(node) ESLintCircularFixesWarning: Circular fixes detected while fixing text.
It is likely that you have conflicting rules in your configuration.
```

ESLint tidak berputar sampai 10 kali. Setelah tiga pass (asli, `"b"`, kembali ke `"a"`), ia
mengenali bahwa output sudah pernah muncul, berhenti, lalu memperingatkan. File kembali ke bentuk
awal dengan satu laporan tersisa.

### Prettier mencetak ulang, bukan menambal

```text
input:  const   total=items.map( x=>x.price ).reduce((a,b)=>a+b,0)
        console.log( total )
output: const total = items.map((x) => x.price).reduce((a, b) => a + b, 0);
        console.log(total);
idempotent: true
```

`printWidth` menentukan kapan sebuah `group` dipecah:

```text
printWidth 80:
const result = someFunction(
  argumentNumberOne,
  argumentNumberTwo,
  argumentNumberThree
);
printWidth 100:
const result = someFunction(argumentNumberOne, argumentNumberTwo, argumentNumberThree);
```

Memformat output Prettier sekali lagi menghasilkan teks yang identik. Baris yang sama dicetak satu
baris atau empat baris hanya karena `printWidth` berbeda, bukan karena gaya penulisan aslinya.

### `TIMING` di paket `ui` repo ini

```text
$ TIMING=8 eslint packages/ui/src
Rule                              | Time (ms) | Relative
react-hooks/static-components     |   757.545 |    89.8%
@typescript-eslint/no-unused-vars |    28.346 |     3.4%
react-hooks/rules-of-hooks        |    20.757 |     2.5%

$ TIMING=3 eslint packages/ui/src --rule 'react-hooks/static-components: off'
Rule                              | Time (ms) | Relative
react-hooks/use-memo              |   554.404 |    86.6%
react-hooks/rules-of-hooks        |    26.469 |     4.1%
@typescript-eslint/no-unused-vars |    25.947 |     4.1%

waktu total: semua rule 1459–1492 ms, tanpa static-components 1485–1575 ms
```

Mematikan rule "termahal" tidak mempercepat lint sama sekali. Biayanya langsung pindah ke
`react-hooks/use-memo`, rule berikutnya yang memakai analisis React Compiler yang sama. Angka
`TIMING` menunjukkan siapa yang memicu pekerjaan, bukan siapa yang bisa dihapus untuk menghemat
waktu.

## Implikasi praktis

- **Pisahkan tugas: Prettier untuk gaya, ESLint untuk bug.** Matikan rule gaya di ESLint (seperti
  yang dilakukan [`@chalidade/eslint-config`](../toolkit/eslint-config.md)) supaya keduanya tidak
  saling menambal.
- **Tulis custom rule di atas AST dan scope, bukan regex.** Dengan selector dan
  `sourceCode.getScope`, rule tidak tertipu nama yang di-shadow, komentar, atau string.
- **Buat fix yang aman dan sempit.** Ganti rentang sekecil mungkin. Kalau perubahan bisa mengubah
  perilaku, pakai `suggest` (perbaikan yang harus dipilih manusia) daripada `fix`.
- **Kalau muncul `ESLintCircularFixesWarning`, cari dua rule yang bertentangan** di config, jangan
  hanya menjalankan `--fix` berulang-ulang.
- **Ukur waktu total sebelum mematikan rule karena `TIMING`.** Analisis yang dibagi akan berpindah ke
  rule lain. Yang menghemat waktu adalah mematikan seluruh kelompok rule itu, atau membatasi file yang
  di-lint.
- **Gunakan AST Explorer** untuk melihat bentuk tree dan mencoba selector sebelum menulis rule.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Jawaban diuji dengan API `Linter` dari ESLint dan
`prettier.format` yang terpasang di repo ini.

1. Sebuah rule mendaftarkan `CallExpression` dan `CallExpression:exit`, lalu mencatat nama `callee`
   setiap kali dipanggil. Apa urutan catatan untuk kode `f(g(h(x)));`?
2. Dengan rule `no-unused-vars`, apakah kode berikut dilaporkan? Kenapa?

   ```js
   let a = 1;
   function f() { a = 2; }
   f();
   ```

3. Rule A mengganti seluruh statement `foo(9);` menjadi `bar(9);`. Rule B mengganti literal `9`
   menjadi `2`. Keduanya aktif saat `--fix`. Apa hasil akhirnya, dan berapa kali file di-lint?
4. Apa output Prettier (parser `babel`, opsi default) untuk input berikut? Bagian mana yang
   dipertahankan dari teks asli?

   ```js
   const x = (1 + 2) * 3
   const y = (a)



   // catatan
   const z = 'hi'
   ```

5. Sebuah rule melapor dengan `suggest` (bukan `fix`) untuk mengganti nama `foo` menjadi `bar`. Apa
   yang terjadi pada kode `foo();` saat `eslint --fix` dijalankan?

::: details Jawaban
1. **`enter f`, `enter g`, `enter h`, `exit h`, `exit g`, `exit f`.** Traversal depth-first masuk
   dari panggilan terluar ke terdalam, lalu `:exit` dipanggil dalam urutan terbalik. Pakai `:exit`
   kalau rule perlu melihat seluruh isi node dulu, misalnya untuk menghitung sesuatu di dalam fungsi.
2. **Ya: `'a' is assigned a value but never used.`** Menulis ke variabel bukan "memakai" variabel.
   Data scope mencatat setiap referensi sebagai baca atau tulis, dan `a` hanya pernah ditulis.
   Pencarian teks akan melihat `a` muncul dua kali dan menganggapnya dipakai.
3. **Hasilnya `bar(2);`, setelah 3 kali lint.** Di pass pertama, kedua fix dilaporkan dengan rentang
   `[0,7]` dan `[4,5]` yang tumpang tindih, jadi hanya fix A yang diterapkan. Pass kedua melihat
   `bar(9);`, dan fix B kini bisa diterapkan. Pass ketiga tidak menemukan fix lagi. Fix yang
   tumpang tindih tidak hilang, hanya ditunda ke pass berikutnya.
4. **Output:**

   ```js
   const x = (1 + 2) * 3;
   const y = a;

   // catatan
   const z = "hi";
   ```

   Tanda kurung `(1 + 2)` tetap ada karena mengubah makna, sedangkan `(a)` dibuang karena tidak.
   Tiga baris kosong menjadi satu, karena Prettier hanya mempertahankan *ada atau tidaknya* baris
   kosong. Komentar tetap ada, dan kutip tunggal diganti kutip ganda.
5. **Tidak ada yang berubah.** Diuji: `fixed` bernilai `false` dan output tetap `foo();`. Laporannya
   masih ada, dengan satu suggestion yang bisa dipilih manusia di editor. `--fix` hanya menerapkan
   `fix`, karena suggestion dipakai untuk perubahan yang bisa mengubah perilaku.
:::

## Sumber primer

- [ESLint: Custom rules](https://eslint.org/docs/latest/extend/custom-rules) dan
  [Selectors](https://eslint.org/docs/latest/extend/selectors)
- [ESLint: Scope Manager](https://eslint.org/docs/latest/extend/scope-manager-interface)
- [ESLint: Circular fixes](https://eslint.org/docs/latest/use/troubleshooting/circular-fixes) dan
  [Profile rule performance](https://eslint.org/docs/latest/extend/custom-rules#profile-rule-performance)
- [ESTree spec](https://github.com/estree/estree)
- [Prettier: Rationale](https://prettier.io/docs/rationale) dan
  [Option philosophy](https://prettier.io/docs/option-philosophy)
- Philip Wadler, [*A prettier printer*](https://homepages.inf.ed.ac.uk/wadler/papers/prettier/prettier.pdf),
  dasar algoritma doc printer
- [AST Explorer](https://astexplorer.net/)
