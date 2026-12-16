# Deep Dives

Topik di sini lebih dalam dari roadmap. Masing-masing menjelaskan **mekanisme** di balik hal yang
biasanya hanya dipakai, dengan eksperimen yang bisa dijalankan sendiri.

| Topik | Status | Terkait tahap |
| --- | --- | --- |
| [Event Loop](event-loop.md) | ✅ | 04, 16 |
| [Browser Rendering Pipeline](browser-rendering-pipeline.md) | ✅ | 03, 16 |
| [CSS Cascade & Specificity](css-cascade.md) | ✅ | 03, 08, 15 |
| [HTTP Caching](http-caching.md) | ✅ | 01, 09, 16, 17 |
| [Efisiensi di React](react-efficiency.md): debounce, memo, transition, virtualisasi | ✅ | 04, 07, 16 |
| [Cara kerja V8](v8.md): parsing, Ignition, TurboFan, hidden classes | ✅ | 04, 16 |
| [Accessibility tree & cara screen reader bekerja](accessibility-tree.md) | ✅ | 02, 07, 15 |
| [React Fiber dari source code](react-fiber.md): work loop, hooks, lanes, commit | ✅ | 07 |
| [Signals: dari Knockout ke TC39 proposal](signals.md): tracking, glitch, push-pull | ✅ | 07 |
| [Module bundler dari nol](module-bundler.md): graph, runtime, tree shaking, splitting | ✅ | 09 |
| [Design system](design-system.md): tokens, governance, versioning | ✅ | 08 |
| [State management](state-management.md): model mental, bukan library | ✅ | 07, 19 |
| [Micro-frontend](micro-frontend.md): kapan dan kapan tidak | ✅ | 09, 18 |
| [Observability front-end](observability.md): error tracking, RUM, tracing | ✅ | 16 |
| [Internationalization (i18n)](i18n.md): `Intl`, plural rules, RTL | ✅ | 02, 03 |
| [Git dari dalam](git-internals.md): objek, ref, index, packfile | ✅ | 05 |
| [jsdom vs browser sungguhan](jsdom-vs-browser.md): apa yang bisa dibuktikan test | ✅ | 11, 02 |
| [Type system TypeScript](typescript-type-system.md): structural typing, erasure, celah soundness | ✅ | 12 |
| [Same-origin policy dan CORS](same-origin-cors.md): preflight, credentials, `SameSite` | ✅ | 13, 14 |
| [Storage di browser](browser-storage.md): kuota, eviction, biaya sinkron IndexedDB | ✅ | 17, 16 |
| [Sesi di browser](browser-sessions.md): cookie `HttpOnly`, token, JWT, dan PKCE | ✅ | 14, 13 |
| [Isi `node_modules`](node-modules.md): hoisting, phantom dependency, store pnpm | ✅ | 06, 09 |
| [Linter dan formatter dari dalam](linter-internals.md): AST, visitor, scope, autofix | ✅ | 10, 12 |
| [Keamanan Electron](electron-security.md): `contextIsolation`, sandbox, preload | ✅ | 20, 13 |

Format setiap deep dive: **pertanyaan pembuka → model mental → mekanisme detail → eksperimen →
implikasi praktis → sumber primer.**
