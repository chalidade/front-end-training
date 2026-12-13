# Deep Dive: Sesi di Browser, Cookie `HttpOnly`, Token, dan PKCE

> Terkait: [14 Authentication](../roadmap/14-authentication.md), [13 Web Security](../roadmap/13-web-security.md).
> Deep dive lain: [Same-origin policy dan CORS](same-origin-cors.md), [Storage di browser](browser-storage.md)

## Pertanyaan pembuka

"Simpan token di cookie `HttpOnly`, jangan di `localStorage`" adalah nasihat yang sering diulang.
Tapi kalau halaman terkena XSS, apa sebenarnya yang dilindungi `HttpOnly`? Apakah penyerang jadi
tidak bisa bertindak atas nama pengguna? JWT disebut "aman karena ditandatangani", jadi apakah isinya
rahasia? Dan kenapa SPA yang memakai OAuth sekarang wajib PKCE, padahal tidak punya client secret?

## Model mental

**Ada dua ancaman berbeda: pencurian kredensial dan penyalahgunaan sesi.** Pencurian berarti
penyerang membawa token keluar dan memakainya dari mesinnya sendiri, kapan saja sampai token itu
kedaluwarsa. Penyalahgunaan berarti penyerang memakai sesi pengguna dari dalam halaman, selama
script-nya masih berjalan di tab itu.

```text
                          XSS di halaman app.example
                    ┌───────────────────────────────────────┐
  localStorage token│ dibaca ─► dikirim ke server penyerang │  ← pencurian: berlaku di luar browser
  cookie HttpOnly   │ tidak terbaca, tapi fetch("/api/...") │  ← penyalahgunaan: browser menempelkan
                    │ tetap membawanya otomatis             │    cookie ke setiap request same-origin
                    └───────────────────────────────────────┘
```

Jadi:

1. **`HttpOnly` mencegah pencurian, bukan penyalahgunaan.** Script tidak bisa membaca cookie itu,
   tapi browser tetap menempelkannya ke request yang dibuat script dari origin yang sama.
2. **Token yang bisa dibaca JavaScript bisa dicuri.** Itu berlaku untuk `localStorage`,
   `sessionStorage`, dan variabel di memory, walaupun memory lebih sulit dijangkau karena tidak
   bertahan setelah reload.
3. **XSS tetap harus dicegah.** Pilihan tempat menyimpan token hanya membatasi dampak setelah XSS
   terjadi.

## Mekanisme detail

### 1. Atribut cookie yang relevan untuk sesi

- `HttpOnly`: cookie tidak muncul di `document.cookie`.
- `Secure`: hanya dikirim lewat HTTPS (localhost dianggap aman).
- `SameSite`: membatasi pengiriman lintas situs. Detailnya ada di deep dive
  [Same-origin policy dan CORS](same-origin-cors.md).
- `Path` dan `Domain`: menentukan URL mana yang menerima cookie. Tanpa `Domain`, cookie hanya untuk
  host yang memasangnya (host-only).

**Prefix nama cookie** adalah aturan yang ditegakkan browser. Cookie bernama `__Secure-` harus
`Secure`. Cookie bernama `__Host-` harus `Secure`, `Path=/`, dan **tanpa** `Domain`. Browser menolak
cookie yang melanggar aturan ini. Dengan begitu, subdomain lain atau koneksi HTTP tidak bisa
menimpa cookie sesi dengan nama yang sama.

### 2. JWT ditandatangani, bukan dienkripsi

JWT terdiri dari tiga bagian base64url: header, payload, dan signature. Signature menjamin isinya
tidak diubah **oleh pihak yang tidak punya kunci**, tapi siapa pun bisa membaca payload. Jangan
taruh data rahasia di sana. Membaca `exp` di client hanya berguna untuk UX (misalnya memperbarui
token sebelum habis). Keputusan otorisasi tetap harus diverifikasi server. Karena JWT tidak
dicek ke database pada setiap request, mencabut JWT sebelum `exp` membutuhkan mekanisme tambahan
seperti daftar blokir atau masa berlaku yang pendek ditambah refresh token.

### 3. Authorization Code Flow dengan PKCE

SPA adalah *public client*: semua kode dan konfigurasinya bisa dibaca pengguna, jadi tidak bisa
menyimpan client secret. Tanpa secret, siapa pun yang mencegat `code` di redirect bisa menukarnya
dengan token. PKCE (RFC 7636) menutup celah itu:

```text
  SPA                                   Authorization server
  verifier = random 32 byte (base64url, 43 karakter)
  challenge = base64url(SHA-256(verifier))
  /authorize?...&code_challenge=…&code_challenge_method=S256 ──►  simpan challenge
  ◄── redirect ?code=…
  POST /token  code + code_verifier ─────────────────────────────►  cek SHA-256(verifier) == challenge
  ◄── access token (+ refresh token)
```

`code` yang dicegat tidak berguna tanpa `verifier`, dan `verifier` tidak pernah lewat URL. Implicit
Flow (token langsung di fragment URL) tidak lagi disarankan karena token bocor lewat riwayat
browser, header `Referer`, dan log.

### 4. Backend-for-Frontend (BFF)

Draf IETF *OAuth 2.0 for Browser-Based Apps* menyebut pola BFF sebagai opsi paling aman: server kecil
milik aplikasi menjalankan OAuth flow, menyimpan token di sisi server, dan memberi browser cookie
sesi `HttpOnly; Secure; SameSite`. Browser tidak pernah memegang access token, jadi XSS tidak bisa
mencurinya. Penyalahgunaan sesi dari dalam halaman tetap mungkin, sesuai model mental di atas.

## Eksperimen

Server Node di `http://localhost:4201`. Halaman `/login` memasang beberapa cookie dan menyimpan
JWT contoh di `localStorage`. Lalu sebuah script dijalankan di halaman lewat Playwright di
Chromium 158, untuk mensimulasikan script yang disuntikkan lewat XSS.

### Cookie yang diterima browser

Server mengirim delapan `Set-Cookie`:

```text
sid=s3cr3t; HttpOnly; Secure; SameSite=Lax; Path=/
ui=dark; Path=/
__Host-ok=1; Secure; Path=/
__Host-domain=1; Secure; Path=/; Domain=localhost
__Host-nopath=1; Secure; Path=/app
__Host-insecure=1; Path=/
__Secure-ok=1; Secure; Path=/
__Secure-insecure=1; Path=/
```

```text
cookies stored by browser: sid (HttpOnly), ui, __Host-ok, __Secure-ok
```

Empat cookie ditolak tanpa pesan apa pun di halaman: `__Host-` dengan `Domain`, `__Host-` dengan
`Path` selain `/`, dan dua cookie berprefix tanpa `Secure`.

### Apa yang bisa dilakukan script yang disuntikkan

```js
document.cookie;                                  // cookie yang terbaca
localStorage.getItem("access_token");            // token di storage
await (await fetch("/api/me")).json();            // baca data pengguna
await (await fetch("/api/transfer", { method: "POST" })).text(); // lakukan aksi
```

```text
documentCookie:    "ui=dark; __Host-ok=1; __Secure-ok=1"
localStorageToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ..."
me:                {"user":"budi","email":"budi@example.test"}
transfer:          "done"

server /api/me cookie=sid=s3cr3t; ui=dark; __Host-ok=1; __Secure-ok=1
server POST /api/transfer cookie=sid=s3cr3t; ui=dark; __Host-ok=1; __Secure-ok=1
```

`sid` tidak muncul di `document.cookie`, jadi tidak bisa dicuri. Tapi log server menunjukkan `sid`
ikut di kedua request yang dibuat script, dan transfer berhasil. Token di `localStorage` terbaca
utuh dan bisa dikirim ke mana saja.

### JWT bisa dibaca siapa pun

```js
JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
```

```text
{"sub":"budi","role":"user","exp":1893456000}
```

Tidak perlu kunci untuk membaca payload. Signature contoh ini bahkan palsu (`c2lnbmF0dXJl` adalah
base64 dari "signature"), dan decoding tetap berhasil. Membaca isi token di client tidak memverifikasi
apa pun.

### PKCE dengan WebCrypto

Contoh dari RFC 7636 Appendix B dihitung ulang di browser:

```js
const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
```

```text
pkceChallenge:       E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
freshVerifierLength: 43
```

Hasilnya sama persis dengan nilai di RFC. Verifier baru dari 32 byte
`crypto.getRandomValues` menghasilkan 43 karakter, batas minimum yang diminta spesifikasi.

## Implikasi praktis

- **Pilih cookie sesi `HttpOnly; Secure; SameSite=Lax` dengan prefix `__Host-`** kalau aplikasi dan
  API bisa berada di origin yang sama atau di belakang BFF. Prefix itu mencegah cookie ditimpa dari
  subdomain lain.
- **Jangan menganggap `HttpOnly` sebagai perlindungan dari XSS.** Cegah XSS dengan escaping, CSP
  strict, dan Trusted Types. Untuk aksi berisiko tinggi, minta konfirmasi ulang seperti password,
  passkey, atau OTP, supaya script yang disuntikkan tidak bisa menyelesaikannya sendirian.
- **Kalau token harus dipegang JavaScript, simpan di memory** dengan masa berlaku pendek, lalu
  perbarui lewat refresh token yang dirotasi. Hindari `localStorage` untuk token yang berumur
  panjang.
- **Jangan menaruh data rahasia di payload JWT**, dan jangan mengambil keputusan otorisasi dari isi
  token di client.
- **Pakai Authorization Code Flow dengan PKCE (`S256`)** untuk SPA, bukan Implicit Flow. Buat
  verifier dari `crypto.getRandomValues`, bukan `Math.random`.

## Sumber primer

- [RFC 6265bis: Cookies](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis):
  `HttpOnly`, `SameSite`, dan prefix `__Secure-`/`__Host-`
- [RFC 7636: Proof Key for Code Exchange (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636)
- [RFC 7519: JSON Web Token](https://datatracker.ietf.org/doc/html/rfc7519)
- [OAuth 2.0 for Browser-Based Apps (IETF draft)](https://datatracker.ietf.org/doc/draft-ietf-oauth-browser-based-apps/)
- [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://datatracker.ietf.org/doc/html/rfc9700)
- [OWASP Cheat Sheet: Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
