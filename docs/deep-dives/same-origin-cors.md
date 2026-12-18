# Deep Dive: Same-Origin Policy dan CORS, Siapa yang Sebenarnya Dilindungi

> Terkait: [13 Web Security](../roadmap/13-web-security.md), [14 Authentication](../roadmap/14-authentication.md).
> Deep dive lain: [HTTP Caching](http-caching.md)

## Pertanyaan pembuka

Error CORS di console terlihat seperti server menolak request. Jadi kalau request diblokir CORS,
apakah server tidak menerimanya? Kalau server membalas `Access-Control-Allow-Origin: *`, apakah
cookie login ikut terkirim? Kenapa `fetch` dengan `Content-Type: application/json` memicu request
`OPTIONS`, sedangkan form biasa tidak? Dan kalau CORS sudah benar, apakah aplikasi aman dari CSRF?

## Model mental

**Same-origin policy membatasi apa yang boleh *dibaca* oleh sebuah halaman, bukan apa yang boleh
*dikirim*.** Halaman di `http://localhost:4001` bebas mengirim request ke origin lain (lewat link,
form, gambar, atau `fetch`). Yang dilarang adalah membaca respons dari origin lain. **CORS adalah
cara server untuk melonggarkan larangan baca itu**: server mengizinkan origin tertentu membaca
responsnya lewat header `Access-Control-*`.

```text
  Halaman (origin A)          Browser                         Server (origin B)
  fetch(B) ───────────────►  kirim request + Origin: A ────►  proses request, kirim respons
                             cek header Access-Control-*  ◄──  (efek samping sudah terjadi)
  baca respons ◄── lolos? ───┘
  TypeError    ◄── gagal? ───┘   ← yang diblokir: membaca, bukan mengirim
```

Dari sini ada tiga konsekuensi:

1. **CORS melindungi pengguna, bukan server.** Yang dicegah adalah situs jahat membaca data
   pengguna yang sedang login di situs lain. Server tetap menerima dan memproses request.
2. **Preflight ada untuk request yang tidak bisa dibuat sebelum CORS lahir.** Form HTML sudah lama
   bisa mengirim `GET` dan `POST` lintas origin, jadi request seperti itu tetap dikirim langsung.
   Method atau header di luar itu (misalnya `PUT`, `application/json`, `Authorization`) harus izin
   dulu lewat `OPTIONS`.
3. **CSRF adalah urusan cookie, bukan CORS.** Request lintas situs yang "sederhana" tetap sampai ke
   server. Yang menentukan apakah request itu membawa sesi pengguna adalah atribut `SameSite` pada
   cookie.

## Mekanisme detail

### 1. Origin dan site itu berbeda

**Origin** adalah gabungan skema, host, dan port: `http://localhost:4001` dan
`http://localhost:4002` adalah dua origin berbeda. **Site** lebih longgar: skema plus "registrable
domain" (domain yang terdaftar, berdasarkan Public Suffix List), tanpa port. Dua origin tadi
berada di site yang sama. `http://127.0.0.1:4001` berbeda site dengan keduanya. Same-origin policy
dan CORS memakai origin, sedangkan `SameSite` pada cookie memakai site. Banyak kebingungan muncul
karena dua konsep ini tertukar.

### 2. Simple request dikirim langsung

Request dianggap "simple" (CORS-safelisted) kalau method-nya `GET`, `HEAD`, atau `POST`, header
yang diset manual hanya dari daftar aman, dan `Content-Type` hanya
`application/x-www-form-urlencoded`, `multipart/form-data`, atau `text/plain`. Untuk request
seperti ini browser langsung mengirimnya dengan header `Origin`, lalu memeriksa respons. Kalau
tidak ada `Access-Control-Allow-Origin` yang cocok, halaman hanya melihat `TypeError: Failed to
fetch`. Server sudah memproses request tersebut.

### 3. Preflight meminta izin sebelum mengirim

Selain kasus di atas, browser mengirim `OPTIONS` lebih dulu dengan `Access-Control-Request-Method`
dan `Access-Control-Request-Headers`. Server harus menjawab dengan `Access-Control-Allow-Origin`,
`-Allow-Methods`, dan `-Allow-Headers` yang cocok. Kalau tidak, request sebenarnya **tidak pernah
dikirim**. Hasil preflight bisa di-cache selama `Access-Control-Max-Age`, jadi request berikutnya
tidak perlu `OPTIONS` lagi.

### 4. Credentials punya aturan lebih ketat

Secara default `fetch` lintas origin tidak membawa cookie (`credentials: "same-origin"`). Dengan
`credentials: "include"`, cookie ikut terkirim, tapi respons hanya boleh dibaca kalau server
membalas origin yang **persis** (bukan `*`) dan `Access-Control-Allow-Credentials: true`. Wildcard
dilarang di sini supaya server tidak bisa secara tidak sengaja membuka data pengguna yang login ke
semua situs. Server yang menyalin header `Origin` mentah-mentah ke respons sebenarnya membuat
wildcard yang lebih berbahaya. Gunakan allowlist, dan tambahkan `Vary: Origin` supaya cache tidak
menyajikan respons untuk origin yang salah.

### 5. `no-cors` dan respons opaque

`mode: "no-cors"` tidak mematikan CORS. Mode ini meminta respons *opaque*: request tetap terkirim,
tapi halaman hanya melihat `status: 0`, `type: "opaque"`, dan body kosong. Ini perilaku yang sama
dengan tag `img` atau `script` lintas origin. Respons opaque berguna untuk Service Worker atau
cache, tapi tidak pernah untuk membaca data.

### 6. `SameSite` menentukan cookie mana yang ikut

- `Strict`: cookie hanya dikirim untuk request dari site yang sama.
- `Lax` (default di Chromium kalau atribut tidak ditulis): seperti `Strict`, kecuali navigasi
  top-level dengan method aman seperti `GET` (misalnya pengguna mengklik link).
- `None`: dikirim ke mana saja, dan wajib disertai `Secure`.

Dengan `Lax`, form `POST` dari situs lain tidak membawa cookie sesi. Itu yang membuat sebagian besar
CSRF klasik gagal. `Lax` tidak cukup kalau aksi berbahaya bisa dipicu lewat `GET`, atau kalau
penyerang berada di site yang sama (misalnya subdomain lain).

## Eksperimen

Dua server Node: halaman di `http://localhost:4001` dan API di `http://localhost:4002`. Setiap
request yang sampai ke API dicatat dengan header `Origin`, `Cookie`, dan header preflight.
Halaman memanggil `fetch` lewat Playwright di Chromium 158. Inti script-nya:

```js
// API: catat setiap request, lalu balas sesuai query ?cors=
const api = http.createServer((req, res) => {
  log.push(`${req.method} ${req.url} origin=${req.headers.origin ?? "-"} cookie=${req.headers.cookie ?? "-"}`);
  const mode = new URL(req.url, "http://x").searchParams.get("cors");
  if (mode === "star") res.setHeader("Access-Control-Allow-Origin", "*");
  if (mode === "cred") {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  // ... OPTIONS dengan ?pre=ok membalas Allow-Methods: PUT, Allow-Headers: content-type, x-token, Max-Age: 600
  res.end(JSON.stringify({ secret: "saldo=42" }));
});
```

### Hasil: request sampai, respons tidak terbaca

```text
--- 1 simple GET, no CORS header
GET /data origin=http://localhost:4001 cookie=-
  page sees: throw TypeError: Failed to fetch
--- 2 simple GET, ACAO *
GET /data?cors=star origin=http://localhost:4001 cookie=-
  page sees: status=200 type=cors body="{\"secret\":\"saldo=42\"}"
--- 3 no-cors mode
GET /data origin=- cookie=-
  page sees: status=0 type=opaque body=""
--- 4 simple POST form-ish, no CORS header
POST /data origin=http://localhost:4001 cookie=-
  page sees: throw TypeError: Failed to fetch
```

Kasus 1 dan 4 adalah inti seluruh deep dive ini. Halaman mendapat error, tapi log server
menunjukkan request **sudah diterima dan diproses**, termasuk `POST` di kasus 4. Kalau endpoint itu
mengubah data, perubahannya terjadi walaupun console penuh error CORS.

### Hasil: preflight dan cache-nya

```text
--- 5 POST json (preflight), server refuses OPTIONS
OPTIONS /data?cors=echo origin=http://localhost:4001 acrm=POST acrh=content-type
  page sees: throw TypeError: Failed to fetch
--- 6 PUT + x-token (preflight ok)
OPTIONS /data?cors=echo&pre=ok origin=http://localhost:4001 acrm=PUT acrh=content-type,x-token
PUT /data?cors=echo&pre=ok origin=http://localhost:4001
  page sees: status=200 type=cors body="{\"secret\":\"saldo=42\"}"
--- 7 same PUT again (preflight cache)
PUT /data?cors=echo&pre=ok origin=http://localhost:4001
  page sees: status=200 type=cors body="{\"secret\":\"saldo=42\"}"
```

Di kasus 5, `POST` dengan JSON tidak pernah sampai ke server. Yang sampai hanya `OPTIONS`. Pesan
console Chromium: *"Request header field content-type is not allowed by
Access-Control-Allow-Headers in preflight response."* Di kasus 7, `Max-Age: 600` membuat browser
langsung mengirim `PUT` tanpa preflight ulang.

### Hasil: cookie dan `SameSite`

API memasang tiga cookie: `lax=1; SameSite=Lax`, `strict=1; SameSite=Strict`, dan
`none=1; SameSite=None; Secure`. Chromium menerima `Secure` di `http://localhost` karena localhost
dianggap secure context.

```text
--- 8 credentials include, ACAO *
GET /data?cors=star origin=http://localhost:4001 cookie=lax=1; none=1; strict=1
  page sees: throw TypeError: Failed to fetch
--- 9 credentials include, ACAO echo + ACAC
GET /data?cors=cred origin=http://localhost:4001 cookie=lax=1; none=1; strict=1
  page sees: status=200 type=cors body="{\"secret\":\"saldo=42\"}"
--- 10 cross-SITE page 127.0.0.1, credentials include
GET /data?cors=cred origin=http://127.0.0.1:4001 cookie=none=1
  page sees: status=200 type=cors body="{\"secret\":\"saldo=42\"}"
--- 11 top-level navigation from 127.0.0.1 via link
GET /nav origin=- cookie=lax=1; none=1
--- 12 cross-site form POST from 127.0.0.1
POST /transfer origin=http://127.0.0.1:4001 cookie=none=1
```

Yang terlihat dari sini:

- **Kasus 8:** cookie tetap terkirim ke server, tapi `*` dengan credentials ditolak saat membaca.
  Pesan Chromium: *"must not be the wildcard '\*' when the request's credentials mode is
  'include'."*
- **Kasus 8 dan 9:** `localhost:4001` ke `localhost:4002` berbeda origin tapi satu site, jadi
  ketiga cookie terkirim, termasuk `Strict`.
- **Kasus 10:** dari `127.0.0.1` (site lain), hanya cookie `SameSite=None` yang ikut. Server yang
  memantulkan origin apa saja membuat situs lain bisa membaca `saldo=42` milik pengguna. Ini bentuk
  nyata dari salah konfigurasi CORS.
- **Kasus 11 dan 12:** klik link dari site lain membawa cookie `Lax`, sedangkan form `POST` dari
  site lain hanya membawa `None`. Kalau cookie sesi memakai `Lax`, form CSRF di kasus 12 sampai ke
  server tanpa sesi pengguna.

## Implikasi praktis

- **Jangan andalkan CORS untuk melindungi endpoint yang mengubah data.** CORS hanya mencegah
  pembacaan. Untuk aksi yang mengubah state, pakai cookie `SameSite=Lax` atau `Strict`, token CSRF,
  atau cek header `Origin` di server.
- **Jangan pernah memakai `GET` untuk aksi yang mengubah data.** Navigasi top-level membawa cookie
  `Lax`, jadi `GET /hapus-akun` tetap rentan.
- **Origin allowlist, bukan pantulan.** Menyalin `Origin` ke `Access-Control-Allow-Origin` sambil
  mengizinkan credentials sama dengan membuka data pengguna untuk semua situs. Tambahkan
  `Vary: Origin`.
- **Error CORS adalah error konfigurasi server.** Memperbaikinya dari front-end (`no-cors`, proxy
  publik) hanya menyembunyikan masalah. `no-cors` menghasilkan respons opaque yang tidak bisa dibaca.
- **Kurangi preflight dengan sengaja, bukan dengan trik.** Set `Access-Control-Max-Age`, atau
  letakkan API di origin yang sama lewat reverse proxy. Jangan mengubah `Content-Type` JSON menjadi
  `text/plain` hanya untuk menghindari `OPTIONS`.
- **Ingat bedanya origin dan site.** Subdomain lain di domain yang sama adalah same-site, jadi
  `SameSite` tidak melindungi dari subdomain yang berhasil disusupi.

## Latihan

Kerjakan dulu sebelum membuka jawabannya. Latihan 4 dan 5 memakai script eksperimen di atas.

1. Halaman di `http://localhost:4001` menjalankan
   `fetch("http://localhost:4002/notes", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" })`.
   Server tidak mengirim header CORS apa pun. Apakah server menerima request ini? Apa yang dilihat
   halaman?
2. Request yang sama diubah: `Content-Type` menjadi `application/json` dan ditambah header
   `Authorization: Bearer abc`. Berapa request yang sampai ke server kalau server tidak menangani
   `OPTIONS`?
3. Server membalas `Access-Control-Allow-Origin: *` dan `Access-Control-Allow-Credentials: true`.
   Front-end memanggil `fetch(url, { credentials: "include" })` dan mendapat error. Apa
   perbaikan yang benar di server?
4. Di script eksperimen, hapus header `Access-Control-Max-Age` dari respons `OPTIONS`. Jalankan kasus
   6 lalu langsung kasus 7, kemudian ulangi dengan jeda 6 detik di antara keduanya. Berapa kali
   `OPTIONS` muncul di log server pada masing-masing percobaan?
5. Aplikasi di `https://app.example.com` dan API di `https://api.example.com`. Cookie sesi API
   memakai `SameSite=Strict`. Apakah cookie itu ikut saat halaman aplikasi memanggil API dengan
   `credentials: "include"`?

::: details Jawaban
1. **Ya, server menerima dan memproses request.** `POST` dengan `text/plain` termasuk simple request,
   jadi tidak ada preflight. Halaman hanya melihat `TypeError: Failed to fetch` karena tidak ada
   `Access-Control-Allow-Origin`. Ini sama dengan kasus 4 di eksperimen.
2. **Satu, yaitu `OPTIONS`.** `application/json` dan `Authorization` sama-sama di luar daftar aman,
   jadi browser meminta izin lebih dulu. Karena preflight gagal, `POST` tidak pernah dikirim, seperti
   kasus 5.
3. **Balas origin yang persis dari allowlist**, misalnya `Access-Control-Allow-Origin:
   http://localhost:4001`, tetap dengan `Access-Control-Allow-Credentials: true`, dan tambahkan
   `Vary: Origin`. Wildcard dilarang untuk request ber-credentials (kasus 8). Jangan memantulkan
   header `Origin` apa adanya, karena itu membuka data untuk semua situs (kasus 10).
4. **Langsung berurutan: satu kali. Dengan jeda 6 detik: dua kali.** Tanpa `Max-Age`, Fetch Standard
   menetapkan masa simpan default 5 detik untuk hasil preflight. Saat dicoba di Chromium 158, log
   server mencatat `OPTIONS PUT PUT` untuk dua `PUT` berurutan, dan `OPTIONS PUT` lagi untuk `PUT`
   setelah jeda 6 detik. Default ini terlalu pendek untuk aplikasi yang memanggil API berkali-kali,
   jadi set `Max-Age` secara eksplisit.
5. **Ya.** `app.example.com` dan `api.example.com` adalah dua origin berbeda, tapi satu site
   (registrable domain-nya sama, `example.com`). `SameSite` memakai site, jadi `Strict` tetap terkirim,
   seperti kasus 8 dan 9. Artinya `SameSite` tidak melindungi dari subdomain lain yang berhasil
   disusupi.
:::

## Sumber primer

- [Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol) dan
  [CORS-safelisted request header](https://fetch.spec.whatwg.org/#cors-safelisted-request-header)
- [HTML Standard: Origin](https://html.spec.whatwg.org/multipage/browsers.html#origin) dan
  [Sites](https://html.spec.whatwg.org/multipage/browsers.html#sites)
- [RFC 6265bis: Cookies, atribut `SameSite`](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis)
- [MDN: Cross-Origin Resource Sharing (CORS)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- [OWASP Cheat Sheet: Cross-Site Request Forgery Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [PortSwigger Web Security Academy: CORS](https://portswigger.net/web-security/cors)
