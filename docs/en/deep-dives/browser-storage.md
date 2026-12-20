# Deep Dive: Browser Storage, Quotas, Eviction, and the Costs You Don't See

> Related: [17 Browser APIs & PWA](../roadmap/17-browser-apis.md), [16 Performance](../roadmap/16-performance.md).
> Other deep dives: [HTTP Caching](http-caching.md), [Event Loop](event-loop.md)

## Opening question

How much data fits in `localStorage`? "5 MB" is the usual answer, but 5 MB of what: bytes or
characters? IndexedDB is called asynchronous, so does saving 50 MB leave the UI completely alone?
If `navigator.storage.estimate()` reports a quota in gigabytes, is the data there safe forever? And
who decides when an offline app's data gets deleted?

## Mental model

**All storage belonging to one origin shares a single "bucket" managed by the browser.**
IndexedDB, the Cache API, and the Origin Private File System count against one shared quota.
`localStorage` and `sessionStorage` have their own, much smaller limit. By default the bucket is
**best-effort**: the browser may delete it when disk space runs low, and it deletes the **whole
origin at once**, not one database at a time.

```text
  origin https://app.example
  ┌──────────────────────────── bucket (best-effort | persistent) ───────────────────────────┐
  │  IndexedDB      Cache API      OPFS           ← one shared quota, async                 │
  └───────────────────────────────────────────────────────────────────────────────────────────┘
  localStorage (≈5 million UTF-16 code units, sync)    cookies (≈4 KB each, sent with every request)
```

Three common misconceptions:

1. **The `localStorage` limit is counted in UTF-16 code units, not bytes.** Text with emoji uses
   up the limit twice as fast.
2. **IndexedDB is only "async" for the disk part.** The stored value is first copied with
   structured clone, synchronously, on the thread that calls `put()`.
3. **A large quota is not a guarantee.** Unless `navigator.storage.persist()` is granted, the
   browser can still delete the data when the disk fills up, or because of a browser's privacy
   policy.

## Detailed mechanism

### 1. `localStorage`: small, synchronous, and blocking

`localStorage` stores string pairs. The HTML Standard suggests a per-origin limit, and every major
browser uses about 5 million UTF-16 code units (keys plus values). Each `setItem` and `getItem` runs
synchronously on the main thread. For small data (theme preference, UI flags) that is fine. For
large data, every read and write holds up the event loop, and the surrounding `JSON.stringify` or
`JSON.parse` adds more cost. Going over the limit makes `setItem` throw `QuotaExceededError`. In
private mode or a sandboxed iframe, even touching `localStorage` can throw.

### 2. IndexedDB: async for disk, sync for structured clone

When you call `store.put(value)`, the browser immediately copies `value` with the structured clone
algorithm. The copy is made **inside the `put()` call**, because once the function returns your code
is free to mutate the original object. Only then does the disk write happen on another thread, with
the result reported through events. So storing one large object, or hundreds of thousands of small
ones, still blocks the main thread for the duration of the clone. The fixes are to split the data
across several transactions, or to write from a Web Worker (IndexedDB is available in workers).

### 3. Quota and `estimate()`

`navigator.storage.estimate()` returns `quota` and `usage` for the origin. The quota depends on the
browser and on disk space. According to its documentation, Chromium lets one origin use up to about
60% of the total disk size, while other browsers use different rules. `usage` is the on-disk size as
the browser sees it, not the number of bytes your app wrote. Chromium compresses IndexedDB values, so
compressible data looks much smaller. The specification also allows browsers to round or add noise
to these numbers so they cannot be used for fingerprinting.

### 4. Eviction: best-effort vs persistent

A best-effort bucket can be deleted without asking when the device is short on space. Browsers
usually pick the least recently used origins (LRU). A persistent bucket is only deleted when the
user deletes it. `navigator.storage.persist()` requests persistent status. Firefox shows a
permission prompt, while Chromium decides on its own based on signals such as bookmarks, installed
apps, or notification permission, with no prompt. Safari adds another rule: script-writable storage
from a site the user has not interacted with for seven days can be deleted, except for web apps
added to the Home Screen.

### 5. What to use when

| Need | Choice | Why |
| --- | --- | --- |
| Small preferences read during first render | `localStorage` | Synchronous, available before hydration |
| Structured app data, offline | IndexedDB | Async, indexed, large quota |
| HTTP responses for offline | Cache API | Stores whole `Request`/`Response` pairs |
| Large files, random access, SQLite | OPFS | Byte access, sync handles in workers |
| Session identity | `HttpOnly` cookie | Not readable from JavaScript, sent with requests |

## Experiment

All measurements were taken in headless Chromium 158 through Playwright, on the page
`http://localhost:4102`. There are two contexts: `newContext()` (no on-disk profile) and
`launchPersistentContext()` (profile on disk). Both give the same results, except for the IndexedDB
`usage` numbers discussed below.

### The `localStorage` limit

The limit was found with a binary search: `setItem("k", ch.repeat(n))` until it throws.

```text
localStorage 'a' (1 unit): max ~5.00 M repetitions
localStorage '😀' (2 UTF-16 units): max ~2.50 M repetitions
error: QuotaExceededError code=22
localStorage 4M chars: setItem=9.9ms getItem=0.2ms (blocking main thread)
```

The limit is 5 million code units, not 5 MB. One emoji takes two code units, so capacity is halved.
Writing 4 million characters blocks the main thread for about 10 ms, before counting
`JSON.stringify`.

### The synchronous cost of IndexedDB

`put()` was measured twice: the duration of the `put()` call itself (synchronous) and the total
time until the transaction completes.

```js
const tx = db.transaction("s", "readwrite");
const t0 = performance.now();
tx.objectStore("s").put(value, key); // structured clone happens here
const putCall = performance.now() - t0;
await new Promise((res) => (tx.oncomplete = res));
```

```text
IDB 50MB zeros: put() call itself 62ms, total 68ms
IDB 50MB random: put() call itself 67ms, total 182ms
IDB 300k small objects: put() call itself 122ms, total 129ms
```

The `put()` call alone blocks for 62 to 122 ms. That is past the 50 ms long task threshold and
enough to ruin INP if it happens right after an interaction. For 300,000 small objects, almost all of
the cost is in cloning, not on disk. The asynchronous part (the gap between the total and the `put()`
call) only becomes noticeable for random data that cannot be compressed.

### `usage` is not the number of bytes written

```text
IDB 50MB zeros:   usage now 2.3 MB
IDB 50MB random:  usage now 52.3 MB
after Cache API 20MB: usage=22.5 MB details={"caches":"20.0 MB","indexedDB":"2.5 MB"}
```

50 MB of zeros is recorded as only 2.3 MB because Chromium compresses IndexedDB values. Random data
does not compress, so it is recorded in full. The Cache API stores responses as they are. In the
context without an on-disk profile, IndexedDB `usage` read only 0.1 MB after writing 50 MB, so do not
use such a context to measure storage size.

### Quota and persistence

```text
estimate: quota=10240.0 MB usage=0.0 MB
persisted=false persist()=false
```

The quota reported in the experiment environment was 10,240 MB for one origin. `persist()` was
denied without a prompt, because this origin has no engagement signals such as a bookmark or an
installation. So despite the large quota, all of that data is still best-effort.

## Practical implications

- **Use `localStorage` only for small data**, such as preferences needed during first render.
  Always wrap it in `try/catch`. `useLocalStorage` in
  [`@chalidade/react-hooks`](../toolkit/react-hooks.md) does this for blocked storage and a full
  quota.
- **Count the limit in characters, not bytes.** Mixed-language or emoji-heavy content uses up 5
  million code units quickly.
- **IndexedDB is not automatically jank-free.** Split large writes into small batches, or move them
  to a Web Worker. Measure the duration of the `put()` call, not just the time until `oncomplete`.
- **Treat all browser storage as a cache.** Sync important data to a server, and make sure the app
  recovers if it opens to an empty bucket.
- **Ask for `persist()` once there is a clear reason**, for example after the user turns on offline
  mode. Show the result of `persisted()` in the app's settings so the user knows.
- **Watch `estimate()` for trends, not exact numbers.** The values are compressed, may be rounded,
  and differ between browsers.

## Exercises

Try them before opening the answers. Exercises 1 to 4 can be run in the browser console on any
`http://localhost` page.

1. Does `localStorage.setItem("k", "中".repeat(4_000_000))` succeed? In UTF-8 that string is 12 MB.
   What about `"😀".repeat(3_000_000)`?
2. Code runs `localStorage.setItem("count", 42)`, then `localStorage.getItem("count") + 1`. What is
   the result, and why?
3. Two tabs have the same origin open. Tab A runs `localStorage.setItem("theme", "dark")` and
   `sessionStorage.setItem("draft", "x")`. Both tabs have a `storage` listener. Which tab gets the
   event? What does `sessionStorage.getItem("draft")` return in tab B?
4. In one IndexedDB transaction, code runs `store.put({ name: "budi", greet() {} }, "fn")`, then
   `const obj = { qty: 1 }`, `store.put(obj, "o")`, and `obj.qty = 99`. What happens on the first
   `put()`? Which `qty` value is stored under key `"o"`?
5. An offline notes app keeps all its data in IndexedDB. A Safari user opens it in a normal tab (not
   from the Home Screen), then doesn't open it for eight days. What is the risk, and what should the
   app do?

::: details Answers
1. **The `"中"` string succeeds, the emoji one does not.** The limit counts UTF-16 code units.
   `"中"` is one code unit, so 4 million characters stay under roughly 5 million, even though the
   string is 12 MB in UTF-8. An emoji takes two code units, so 3 million emoji need 6 million units
   and `setItem` throws `QuotaExceededError`. The experiment above measured the emoji limit at about
   2.5 million.
2. **The result is `"421"`.** `localStorage` only stores strings, so `42` becomes `"42"`. Tested in
   Chromium 158: `typeof localStorage.getItem("n")` is `"string"`. Adding a number to a string
   concatenates. Use `Number(...)`, or store JSON and `JSON.parse` it when reading.
3. **Only tab B gets the event**, carrying `theme:null->dark`. The `storage` event is not fired in
   the tab that made the change, so tab A must update its own UI. `sessionStorage` in tab B returns
   `null`, because `sessionStorage` belongs to a single tab and does not sync between tabs.
4. **The first `put()` throws `DataCloneError` right away**, synchronously inside the call, not
   through an `error` event. Functions cannot be cloned. Under key `"o"` the stored value is
   `{"qty":1}`. The structured clone is made when `put()` is called, so later changes are not
   included. This is also why the cloning cost lands on the main thread, as measured in the
   experiment.
5. **Safari may delete the data.** Storage written by script for a site that has not been visited
   for seven days can be deleted, except for apps added to the Home Screen. Sync the notes to a
   server, invite the user to add the app to the Home Screen if offline mode matters, and make sure
   the app recovers cleanly if the database is empty on launch.
:::

## Primary sources

- [Storage Standard](https://storage.spec.whatwg.org/): buckets, best-effort vs persistent,
  `estimate()`, and `persist()`
- [HTML Standard: Web storage](https://html.spec.whatwg.org/multipage/webstorage.html)
- [Indexed Database API 3.0](https://w3c.github.io/IndexedDB/) and
  [HTML Standard: structured clone](https://html.spec.whatwg.org/multipage/structured-data.html)
- [MDN: Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [web.dev: Storage for the web](https://web.dev/articles/storage-for-the-web)
- [WebKit: Full Third-Party Cookie Blocking and More](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
  (the seven-day cap on script-writable storage)
