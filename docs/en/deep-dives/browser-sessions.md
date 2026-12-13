# Deep Dive: Sessions in the Browser, `HttpOnly` Cookies, Tokens, and PKCE

> Related: [14 Authentication](../roadmap/14-authentication.md), [13 Web Security](../roadmap/13-web-security.md).
> Other deep dives: [The same-origin policy and CORS](same-origin-cors.md), [Browser storage](browser-storage.md)

## Opening question

"Store the token in an `HttpOnly` cookie, not in `localStorage`" is advice you hear again and again.
But if the page suffers an XSS, what does `HttpOnly` actually protect? Does it stop the attacker from
acting as the user? JWTs are called "secure because they are signed", so is their content secret?
And why must SPAs using OAuth now use PKCE when they have no client secret?

## Mental model

**There are two different threats: credential theft and session abuse.** Theft means the attacker
carries the token away and uses it from their own machine, any time until it expires. Abuse means
the attacker uses the user's session from inside the page, for as long as their script keeps running
in that tab.

```text
                          XSS on app.example
                    ┌────────────────────────────────────────┐
  localStorage token│ read ─► sent to the attacker's server  │  ← theft: works outside the browser
  HttpOnly cookie   │ unreadable, but fetch("/api/...")      │  ← abuse: the browser attaches the
                    │ still carries it automatically         │    cookie to every same-origin request
                    └────────────────────────────────────────┘
```

So:

1. **`HttpOnly` prevents theft, not abuse.** Scripts cannot read the cookie, but the browser still
   attaches it to same-origin requests the script makes.
2. **A token JavaScript can read can be stolen.** That applies to `localStorage`, `sessionStorage`,
   and in-memory variables, although memory is harder to reach because it does not survive a reload.
3. **XSS still has to be prevented.** Where you store the token only limits the damage once XSS has
   happened.

## Detailed mechanism

### 1. Cookie attributes that matter for sessions

- `HttpOnly`: the cookie does not appear in `document.cookie`.
- `Secure`: only sent over HTTPS (localhost counts as secure).
- `SameSite`: limits cross-site sending. The details are in the
  [same-origin policy and CORS](same-origin-cors.md) deep dive.
- `Path` and `Domain`: decide which URLs receive the cookie. Without `Domain`, the cookie only goes
  to the host that set it (host-only).

**Cookie name prefixes** are rules the browser enforces. A cookie named `__Secure-` must be
`Secure`. A cookie named `__Host-` must be `Secure`, `Path=/`, and have **no** `Domain`. The browser
rejects cookies that break these rules. That way another subdomain or an HTTP connection cannot
overwrite the session cookie with one of the same name.

### 2. JWTs are signed, not encrypted

A JWT has three base64url parts: header, payload, and signature. The signature guarantees the content
was not changed **by anyone without the key**, but anyone can read the payload. Do not put secrets in
it. Reading `exp` on the client is only useful for UX (for example, refreshing the token before it
expires). Authorization decisions must still be verified by the server. Because a JWT is not checked
against a database on every request, revoking one before `exp` needs an extra mechanism such as a
deny list, or short lifetimes plus refresh tokens.

### 3. Authorization Code Flow with PKCE

An SPA is a *public client*: all of its code and configuration can be read by the user, so it cannot
keep a client secret. Without a secret, anyone who intercepts the `code` in the redirect can exchange
it for a token. PKCE (RFC 7636) closes that gap:

```text
  SPA                                   Authorization server
  verifier = random 32 bytes (base64url, 43 characters)
  challenge = base64url(SHA-256(verifier))
  /authorize?...&code_challenge=…&code_challenge_method=S256 ──►  store challenge
  ◄── redirect ?code=…
  POST /token  code + code_verifier ─────────────────────────────►  check SHA-256(verifier) == challenge
  ◄── access token (+ refresh token)
```

An intercepted `code` is useless without the `verifier`, and the `verifier` never travels in a URL.
The Implicit Flow (token straight in the URL fragment) is no longer recommended because the token
leaks through browser history, the `Referer` header, and logs.

### 4. Backend-for-Frontend (BFF)

The IETF draft *OAuth 2.0 for Browser-Based Apps* names the BFF pattern as the most secure option: a
small server owned by the app runs the OAuth flow, keeps tokens on the server side, and gives the
browser an `HttpOnly; Secure; SameSite` session cookie. The browser never holds an access token, so
XSS cannot steal one. Session abuse from inside the page is still possible, as the mental model
above shows.

## Experiment

A Node server at `http://localhost:4201`. The `/login` page sets several cookies and stores a sample
JWT in `localStorage`. Then a script runs in the page through Playwright in Chromium 158, simulating
a script injected through XSS.

### Cookies the browser accepts

The server sends eight `Set-Cookie` headers:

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

Four cookies are rejected with no message on the page: the `__Host-` cookie with `Domain`, the
`__Host-` cookie with a `Path` other than `/`, and the two prefixed cookies without `Secure`.

### What an injected script can do

```js
document.cookie;                                  // readable cookies
localStorage.getItem("access_token");            // token in storage
await (await fetch("/api/me")).json();            // read user data
await (await fetch("/api/transfer", { method: "POST" })).text(); // perform an action
```

```text
documentCookie:    "ui=dark; __Host-ok=1; __Secure-ok=1"
localStorageToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ..."
me:                {"user":"budi","email":"budi@example.test"}
transfer:          "done"

server /api/me cookie=sid=s3cr3t; ui=dark; __Host-ok=1; __Secure-ok=1
server POST /api/transfer cookie=sid=s3cr3t; ui=dark; __Host-ok=1; __Secure-ok=1
```

`sid` does not appear in `document.cookie`, so it cannot be stolen. But the server log shows `sid`
attached to both requests the script made, and the transfer went through. The token in
`localStorage` is read in full and can be sent anywhere.

### Anyone can read a JWT

```js
JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
```

```text
{"sub":"budi","role":"user","exp":1893456000}
```

No key is needed to read the payload. The signature in this sample is even fake (`c2lnbmF0dXJl` is
base64 for "signature"), and decoding still works. Reading a token's content on the client verifies
nothing.

### PKCE with WebCrypto

The example from RFC 7636 Appendix B, recomputed in the browser:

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

The result matches the RFC exactly. A fresh verifier from 32 bytes of `crypto.getRandomValues` comes
out at 43 characters, the minimum the specification requires.

## Practical implications

- **Prefer an `HttpOnly; Secure; SameSite=Lax` session cookie with the `__Host-` prefix** when the app
  and API can share an origin or sit behind a BFF. The prefix stops other subdomains from
  overwriting the cookie.
- **Do not treat `HttpOnly` as XSS protection.** Prevent XSS with escaping, a strict CSP, and Trusted
  Types. For high-risk actions, ask for re-confirmation such as a password, passkey, or OTP, so an
  injected script cannot finish them on its own.
- **If JavaScript must hold a token, keep it in memory** with a short lifetime, and renew it through
  a rotated refresh token. Avoid `localStorage` for long-lived tokens.
- **Do not put secrets in a JWT payload**, and do not make authorization decisions from token
  content on the client.
- **Use the Authorization Code Flow with PKCE (`S256`)** for SPAs, not the Implicit Flow. Generate
  the verifier with `crypto.getRandomValues`, not `Math.random`.

## Primary sources

- [RFC 6265bis: Cookies](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis):
  `HttpOnly`, `SameSite`, and the `__Secure-`/`__Host-` prefixes
- [RFC 7636: Proof Key for Code Exchange (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636)
- [RFC 7519: JSON Web Token](https://datatracker.ietf.org/doc/html/rfc7519)
- [OAuth 2.0 for Browser-Based Apps (IETF draft)](https://datatracker.ietf.org/doc/draft-ietf-oauth-browser-based-apps/)
- [OAuth 2.0 Security Best Current Practice (RFC 9700)](https://datatracker.ietf.org/doc/html/rfc9700)
- [OWASP Cheat Sheet: Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
