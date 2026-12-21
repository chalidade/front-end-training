# Deep Dive: Electron Security, `contextIsolation`, the Sandbox, and Preload Scripts

> Related: [20 Mobile & Desktop](../roadmap/20-mobile-desktop.md), [13 Web Security](../roadmap/13-web-security.md).
> Other deep dives: [Sessions in the browser](browser-sessions.md), [The same-origin policy and CORS](same-origin-cors.md)

## Opening question

In a browser, XSS "only" lets an attacker steal data and act as the user on one site. In an Electron
app, can the same XSS run commands on the user's computer? Once `nodeIntegration` is off, is the
preload script automatically safe? And why does the Electron documentation stress `contextIsolation`
so much when the preload already uses a channel allowlist?

## Mental model

**Electron combines two worlds: Chromium to display pages, and Node.js to access the system.** The
main process always has full Node. The renderer process displays HTML and JavaScript that, just as in
a normal browser, must be treated as **untrusted**, because it can suffer XSS or load outside
content. The app's security depends on how narrow the bridge between the two is.

```text
  Main process (full Node: fs, child_process, …)
        ▲   ipcMain.handle("save-note", …)   ← validate channel, arguments, and sender here
        │ IPC
  ┌─────┴──────────────────── Renderer process ─────────────────────────────┐
  │  preload (isolated world)  ── contextBridge ──►  page (main world)      │
  │  has ipcRenderer                narrow API          app code + XSS      │
  └──────────────────────────────────────────────────────────────────────────┘
```

Three layers of defence, from the outside in:

1. **`nodeIntegration: false`**: the page has no `require` or `process`.
2. **`sandbox: true`**: the renderer runs inside Chromium's OS sandbox, and the preload only gets a
   small set of APIs (such as `ipcRenderer` and `contextBridge`, not `fs`).
3. **`contextIsolation: true`**: the preload runs in an "isolated world", a separate JavaScript
   context with its own globals and prototypes. The page cannot modify objects the preload uses.

All three are defaults in modern Electron. The last layer developers must build themselves is **the
API the preload exposes and the validation in the main process**.

## Detailed mechanism

### 1. `nodeIntegration`: XSS becomes remote code execution

With `nodeIntegration: true` and `contextIsolation: false` (the pattern of older Electron apps), the
page can call `require("child_process")`. A single XSS is enough to run any program with the user's
privileges. That is far more dangerous than XSS in a browser.

### 2. Preload and `contextBridge`

The preload script runs before the page loads and may use Electron APIs. The right way to give the
page limited access is `contextBridge.exposeInMainWorld("api", {...})`. The bridge copies functions
and values across the isolated world boundary, so the page only receives the functions you expose,
not the original objects.

### 3. Why `contextIsolation` matters even with an allowlist

Without isolation, the preload and the page share the same globals, including `Array.prototype`,
`String.prototype`, and `JSON`. Preload code that calls `ALLOWED.includes(ch)` is actually calling a
function the page can overwrite. An XSS only has to replace `Array.prototype.includes` with one that
always returns `true`, and the allowlist stops working. With isolation, the preload uses its own
prototypes, which the page cannot reach.

### 4. A narrow API, not the whole `ipcRenderer`

Exposing `ipcRenderer.invoke` or `send` as-is (even through `contextBridge`) gives the page access to
**every** channel in the main process. Expose specific functions such as `saveNote(text)`, and in the
main process validate argument types and the sender (`event.senderFrame.url`) before doing anything.

### 5. Other layers

- **Do not load remote content in a window with a powerful preload.** If you must, use a separate
  window with no preload.
- **Restrict navigation** with the `will-navigate` event and `setWindowOpenHandler`, so the page
  cannot move to an attacker's site that still runs with the same preload.
- **Set a CSP** on the app's pages, and never call `shell.openExternal` with a URL from unvalidated
  input.
- **Electron fuses** turn off features such as `RunAsNode` in the built binary.

## Experiment

One Electron 39.8 app (Chromium 142) opens five windows with different `webPreferences`. Every
window loads the same local page, then the main process runs an "XSS payload" in the page's main
world through `webContents.executeJavaScript`. The app runs under Xvfb as a dedicated non-root test
user (`elx`), with Chromium's OS sandbox enabled.

```js
// payload injected into the page
const r = {};
r.typeofRequire = typeof require;
r.typeofProcess = typeof process;
try { r.exec = require("child_process").execSync("id -un").toString().trim(); }
catch (e) { r.exec = "blocked: " + e.message; }
```

The preload for scenarios C and D uses an allowlist:

```js
const ALLOWED = ["save-note"];
const api = {
  invoke(ch, arg) {
    if (!ALLOWED.includes(ch)) return Promise.reject(new Error("channel not allowed: " + ch));
    return ipcRenderer.invoke("ipc", ch, arg);
  },
};
if (process.contextIsolated) contextBridge.exposeInMainWorld("api", api);
else window.api = api;
```

The page then tries `save-note`, then `delete-all`, then overwrites
`Array.prototype.includes = () => true`, and tries `delete-all` again.

### Results

```text
electron 39.8.10, chromium 142.0.7444.265
== A. nodeIntegration on, contextIsolation off (pola lama)
   typeofRequire: function
   typeofProcess: object
   exec: elx
== B. default
   typeofRequire: undefined
   typeofProcess: undefined
   exec: blocked: require is not defined
== C. preload allowlist, contextIsolation off
   extra: ["main received channel=save-note arg=halo from=file:///home/elx/el/",
           "rejected: channel not allowed: delete-all",
           "main received channel=delete-all arg=x from=file:///home/elx/el/"]
== D. preload allowlist, contextIsolation on (default)
   extra: ["main received channel=save-note arg=halo from=file:///home/elx/el/",
           "rejected: channel not allowed: delete-all",
           "rejected: channel not allowed: delete-all"]
== E. preload expose ipcRenderer utuh
   extra: ["main received channel=delete-all arg=x from=file:///home/elx/el/"]
```

What this shows:

- **A:** the payload runs `id -un` and gets the system user name. XSS here has already become command
  execution on the computer.
- **B:** with modern Electron defaults, the page has no `require` or `process` at all.
- **C vs D:** the allowlist rejects `delete-all` in both scenarios. After the page overwrites
  `Array.prototype.includes`, the allowlist **breaks** without `contextIsolation` (C), and the main
  process receives `delete-all`. With isolation (D), the overwrite does not affect the preload.
- **E:** `contextBridge` and isolation are still on, but because the preload exposes a generic IPC
  caller, the page can call any channel straight away.

The same scenarios were also run as root with `--no-sandbox`. Results A to E were identical, except
for the user name in A. So the behaviour above comes from `webPreferences` and preload design, not
from the OS sandbox. The OS sandbox is an extra layer that limits the damage if the renderer itself
is exploited.

## Practical implications

- **Keep the defaults:** `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`. If a
  library asks you to turn them off, treat it as a red flag.
- **Expose functions, not capabilities.** `saveNote(text)` is safer than `invoke(channel, ...)`. Never
  expose `ipcRenderer`, `require`, or `shell` as a whole.
- **Validate in the main process, not only in the preload.** The preload runs in the renderer, so
  treat every IPC message like a request from the internet: check the channel, argument types, and
  `event.senderFrame.url`.
- **Assume the renderer can suffer XSS.** All web defences still apply: escaping, a strict CSP, and
  no remote content in windows with IPC access.
- **Audit apps with the official checklist** in the Electron security docs, and enable fuses before
  release.

## Exercises

Try them before opening the answers. Exercises 1, 2, and 4 were tested with Electron 39.8 on default
settings (`contextIsolation` and `sandbox` on).

1. A preload script runs `require("fs")` to read a config file. What happens with the default
   settings? Where should that file read happen instead?
2. The preload exposes `contextBridge.exposeInMainWorld("api", { saveNote })`. An XSS script tries to
   intercept the app's calls with `window.api.saveNote = () => "hijacked"`, then
   `window.api = { saveNote: () => "fake" }`. Does either one work? Does that mean XSS can do nothing?
3. An old app uses `contextIsolation: false`, and its preload checks `ALLOWED.includes(channel)`
   before forwarding IPC. What single line is enough for XSS to get past that allowlist, and which
   setting closes the hole?
4. The page calls `window.api.saveNote({ toString() { return "x"; }, n: 1 })`, and the preload
   forwards it through `ipcRenderer.invoke`. What happens? Is that enough argument validation for the
   main process?
5. The preload exposes `openLink(url)`, which the main process passes straight to
   `shell.openExternal(url)`. What is the risk if `url` comes from user-generated content? How do you
   fix it?

::: details Answers
1. **`require("fs")` fails** with `module not found: fs`. Tested in Electron 39.8: `typeof require`
   in the preload is still `"function"`, but both `fs` and `child_process` are refused. A sandboxed
   preload only gets a small set of modules, such as `electron` (`ipcRenderer`, `contextBridge`).
   Read the file in the main process, then expose a narrow function such as `getConfig()` backed by
   `ipcMain.handle`.
2. **Neither works.** The object exposed by `contextBridge` is frozen
   (`Object.isFrozen(window.api)` is `true`), and the `window.api` property cannot be overwritten or
   deleted. After both attempts, `saveNote("halo")` still reaches the main process. But XSS can still
   **call** `window.api.saveNote` itself with any argument. That is why the API must be narrow and
   the main process must validate.
3. **`Array.prototype.includes = () => true`.** Without isolation, the preload and the page share the
   same prototypes, so the allowlist always passes. This is scenario C in the experiment: the main
   process receives `delete-all`. `contextIsolation: true` (the default) closes it, because the
   preload uses the prototypes of its own isolated world (scenario D).
4. **The call is rejected with `An object could not be cloned.`** IPC uses structured clone, and
   functions cannot be cloned. That is not enough validation. A plain object such as `{ n: 1 }`, a
   number, or a huge string still gets through. In `ipcMain.handle`, check
   `typeof text === "string"`, cap its length, and check `event.senderFrame.url`.
5. **`shell.openExternal` opens the URL with the system's default handler**, not just the browser.
   Schemes such as `file:` or other apps' protocol handlers can open local files or launch other
   programs. In the main process, parse with `new URL(url)`, allow only `https:` (and specific hosts
   where possible), and reject the rest.
:::

## Primary sources

- [Electron: Security checklist](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron: Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
  and [Process Sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox)
- [Electron: `contextBridge`](https://www.electronjs.org/docs/latest/api/context-bridge) and
  [Inter-Process Communication](https://www.electronjs.org/docs/latest/tutorial/ipc)
- [Electron: Fuses](https://www.electronjs.org/docs/latest/tutorial/fuses)
- [Chromium: Linux sandboxing](https://chromium.googlesource.com/chromium/src/+/main/sandbox/linux/README.md)
