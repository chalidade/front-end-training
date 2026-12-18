# Deep Dive: The Same-Origin Policy and CORS, Who Is Actually Protected

> Related: [13 Web Security](../roadmap/13-web-security.md), [14 Authentication](../roadmap/14-authentication.md).
> Other deep dives: [HTTP Caching](http-caching.md)

## Opening question

A CORS error in the console looks like the server rejected the request. So if CORS blocks a
request, did the server never receive it? If the server answers `Access-Control-Allow-Origin: *`,
are login cookies sent along? Why does a `fetch` with `Content-Type: application/json` trigger an
`OPTIONS` request when a plain form does not? And if CORS is configured correctly, is the app safe
from CSRF?

## Mental model

**The same-origin policy limits what a page may *read*, not what it may *send*.** A page at
`http://localhost:4001` is free to send requests to other origins (through links, forms, images, or
`fetch`). What it may not do is read the response from another origin. **CORS is how a server
relaxes that read restriction**: the server allows specific origins to read its responses through
`Access-Control-*` headers.

```text
  Page (origin A)             Browser                         Server (origin B)
  fetch(B) ───────────────►  send request + Origin: A ─────►  process request, send response
                             check Access-Control-* headers ◄─ (side effects already happened)
  read response ◄── pass? ───┘
  TypeError     ◄── fail? ───┘   ← what is blocked: reading, not sending
```

Three consequences follow:

1. **CORS protects users, not servers.** It stops a malicious site from reading the data of a user
   who is logged in to another site. The server still receives and processes the request.
2. **Preflight exists for requests that could not be made before CORS existed.** HTML forms have
   long been able to send cross-origin `GET` and `POST`, so such requests are still sent directly.
   Methods or headers beyond that (for example `PUT`, `application/json`, `Authorization`) must ask
   for permission first through `OPTIONS`.
3. **CSRF is about cookies, not CORS.** A "simple" cross-site request still reaches the server.
   Whether it carries the user's session is decided by the cookie's `SameSite` attribute.

## Detailed mechanism

### 1. Origin and site are different things

An **origin** is the combination of scheme, host, and port: `http://localhost:4001` and
`http://localhost:4002` are two different origins. A **site** is looser: the scheme plus the
registrable domain (based on the Public Suffix List), without the port. Those two origins are on
the same site. `http://127.0.0.1:4001` is a different site from both. The same-origin policy and
CORS use origins, while the cookie `SameSite` attribute uses sites. A lot of confusion comes from
mixing the two up.

### 2. Simple requests are sent directly

A request is "simple" (CORS-safelisted) when its method is `GET`, `HEAD`, or `POST`, any manually
set headers come from the safe list, and `Content-Type` is only
`application/x-www-form-urlencoded`, `multipart/form-data`, or `text/plain`. For these, the browser
sends the request right away with an `Origin` header and then checks the response. If there is no
matching `Access-Control-Allow-Origin`, the page only sees `TypeError: Failed to fetch`. The server
has already processed the request.

### 3. Preflight asks for permission before sending

In every other case the browser first sends `OPTIONS` with `Access-Control-Request-Method` and
`Access-Control-Request-Headers`. The server must answer with matching
`Access-Control-Allow-Origin`, `-Allow-Methods`, and `-Allow-Headers`. Otherwise the actual request
is **never sent**. The preflight result can be cached for `Access-Control-Max-Age`, so later
requests skip the `OPTIONS` round trip.

### 4. Credentials have stricter rules

By default a cross-origin `fetch` does not carry cookies (`credentials: "same-origin"`). With
`credentials: "include"` cookies are sent, but the response may only be read if the server replies
with the **exact** origin (not `*`) and `Access-Control-Allow-Credentials: true`. The wildcard is
forbidden here so a server cannot accidentally expose logged-in user data to every site. A server
that copies the `Origin` header straight into the response has effectively built a more dangerous
wildcard. Use an allowlist, and add `Vary: Origin` so caches do not serve a response meant for a
different origin.

### 5. `no-cors` and opaque responses

`mode: "no-cors"` does not turn CORS off. It asks for an *opaque* response: the request is still
sent, but the page only sees `status: 0`, `type: "opaque"`, and an empty body. This is the same
behaviour as a cross-origin `img` or `script` tag. Opaque responses are useful for Service Workers
or caching, never for reading data.

### 6. `SameSite` decides which cookies are sent

- `Strict`: the cookie is sent only for requests from the same site.
- `Lax` (Chromium's default when the attribute is missing): like `Strict`, except for top-level
  navigations with a safe method such as `GET` (for example, the user clicks a link).
- `None`: sent everywhere, and must be combined with `Secure`.

With `Lax`, a `POST` form from another site does not carry the session cookie. That is why most
classic CSRF attacks fail. `Lax` is not enough when a dangerous action can be triggered by `GET`, or
when the attacker is on the same site (for example, another subdomain).

## Experiment

Two Node servers: the page at `http://localhost:4001` and the API at `http://localhost:4002`. Every
request that reaches the API is logged with its `Origin`, `Cookie`, and preflight headers. The page
calls `fetch` through Playwright in Chromium 158. The core of the script:

```js
// API: log every request, then answer according to ?cors=
const api = http.createServer((req, res) => {
  log.push(`${req.method} ${req.url} origin=${req.headers.origin ?? "-"} cookie=${req.headers.cookie ?? "-"}`);
  const mode = new URL(req.url, "http://x").searchParams.get("cors");
  if (mode === "star") res.setHeader("Access-Control-Allow-Origin", "*");
  if (mode === "cred") {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  }
  // ... OPTIONS with ?pre=ok replies Allow-Methods: PUT, Allow-Headers: content-type, x-token, Max-Age: 600
  res.end(JSON.stringify({ secret: "saldo=42" }));
});
```

### Result: the request arrives, the response cannot be read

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

Cases 1 and 4 are the heart of this deep dive. The page gets an error, but the server log shows the
request **was received and processed**, including the `POST` in case 4. If that endpoint changed
data, the change happened even though the console is full of CORS errors.

### Result: preflight and its cache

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

In case 5 the JSON `POST` never reaches the server. Only `OPTIONS` does. Chromium's console says:
*"Request header field content-type is not allowed by Access-Control-Allow-Headers in preflight
response."* In case 7, `Max-Age: 600` lets the browser send the `PUT` straight away without another
preflight.

### Result: cookies and `SameSite`

The API sets three cookies: `lax=1; SameSite=Lax`, `strict=1; SameSite=Strict`, and
`none=1; SameSite=None; Secure`. Chromium accepts `Secure` on `http://localhost` because localhost
is treated as a secure context.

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

What this shows:

- **Case 8:** cookies still reach the server, but `*` with credentials is rejected at read time.
  Chromium says: *"must not be the wildcard '\*' when the request's credentials mode is
  'include'."*
- **Cases 8 and 9:** `localhost:4001` to `localhost:4002` is cross-origin but same-site, so all
  three cookies are sent, including `Strict`.
- **Case 10:** from `127.0.0.1` (another site), only the `SameSite=None` cookie is sent. A server
  that reflects any origin lets another site read the user's `saldo=42`. This is what a CORS
  misconfiguration looks like in practice.
- **Cases 11 and 12:** clicking a link from another site carries the `Lax` cookie, while a `POST`
  form from another site carries only `None`. If the session cookie uses `Lax`, the CSRF form in
  case 12 reaches the server without the user's session.

## Practical implications

- **Do not rely on CORS to protect endpoints that change data.** CORS only prevents reading. For
  state-changing actions, use `SameSite=Lax` or `Strict` cookies, CSRF tokens, or check the
  `Origin` header on the server.
- **Never use `GET` for actions that change data.** Top-level navigations carry `Lax` cookies, so
  `GET /delete-account` stays vulnerable.
- **Allowlist origins, do not reflect them.** Copying `Origin` into `Access-Control-Allow-Origin`
  while allowing credentials opens user data to every site. Add `Vary: Origin`.
- **A CORS error is a server configuration error.** "Fixing" it from the front end (`no-cors`, a
  public proxy) only hides the problem. `no-cors` gives you an opaque response you cannot read.
- **Reduce preflights on purpose, not with tricks.** Set `Access-Control-Max-Age`, or put the API on
  the same origin behind a reverse proxy. Do not change a JSON `Content-Type` to `text/plain` just
  to avoid `OPTIONS`.
- **Remember the difference between origin and site.** Another subdomain of the same domain is
  same-site, so `SameSite` does not protect you from a compromised subdomain.

## Exercises

Try them before opening the answers. Exercises 4 and 5 use the experiment script above.

1. A page at `http://localhost:4001` runs
   `fetch("http://localhost:4002/notes", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" })`.
   The server sends no CORS headers at all. Does the server receive this request? What does the
   page see?
2. The same request is changed: `Content-Type` becomes `application/json` and an
   `Authorization: Bearer abc` header is added. How many requests reach the server if it does not
   handle `OPTIONS`?
3. The server replies with `Access-Control-Allow-Origin: *` and
   `Access-Control-Allow-Credentials: true`. The front end calls `fetch(url, { credentials: "include" })`
   and gets an error. What is the right fix on the server?
4. In the experiment script, remove the `Access-Control-Max-Age` header from the `OPTIONS` response.
   Run case 6 and then case 7 immediately, then repeat with a 6-second pause between them. How many
   times does `OPTIONS` appear in the server log in each attempt?
5. The app is at `https://app.example.com` and the API at `https://api.example.com`. The API's
   session cookie uses `SameSite=Strict`. Is that cookie sent when the app page calls the API with
   `credentials: "include"`?

::: details Answers
1. **Yes, the server receives and processes the request.** A `POST` with `text/plain` is a simple
   request, so there is no preflight. The page only sees `TypeError: Failed to fetch` because there
   is no `Access-Control-Allow-Origin`. This matches case 4 in the experiment.
2. **One: the `OPTIONS`.** `application/json` and `Authorization` are both outside the safelist, so
   the browser asks for permission first. Because the preflight fails, the `POST` is never sent, as
   in case 5.
3. **Reply with the exact origin from an allowlist**, for example
   `Access-Control-Allow-Origin: http://localhost:4001`, keep
   `Access-Control-Allow-Credentials: true`, and add `Vary: Origin`. The wildcard is forbidden for
   credentialed requests (case 8). Do not reflect the `Origin` header as-is, because that opens the
   data to every site (case 10).
4. **Back to back: once. With a 6-second pause: twice.** Without `Max-Age`, the Fetch Standard sets a
   default cache lifetime of 5 seconds for preflight results. Tried in Chromium 158, the server log
   showed `OPTIONS PUT PUT` for two consecutive `PUT`s, and `OPTIONS PUT` again for a `PUT` after a
   6-second pause. That default is too short for an app that calls the API repeatedly, so set
   `Max-Age` explicitly.
5. **Yes.** `app.example.com` and `api.example.com` are two different origins but the same site
   (they share the registrable domain `example.com`). `SameSite` works on sites, so `Strict` is still
   sent, as in cases 8 and 9. That is why `SameSite` does not protect you from a compromised
   subdomain.
:::

## Primary sources

- [Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol) and
  [CORS-safelisted request header](https://fetch.spec.whatwg.org/#cors-safelisted-request-header)
- [HTML Standard: Origin](https://html.spec.whatwg.org/multipage/browsers.html#origin) and
  [Sites](https://html.spec.whatwg.org/multipage/browsers.html#sites)
- [RFC 6265bis: Cookies, the `SameSite` attribute](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis)
- [MDN: Cross-Origin Resource Sharing (CORS)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)
- [OWASP Cheat Sheet: Cross-Site Request Forgery Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [PortSwigger Web Security Academy: CORS](https://portswigger.net/web-security/cors)
