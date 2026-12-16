# Deep Dives

The topics here go deeper than the roadmap. Each one explains the **mechanism** behind something you
usually just use, with experiments you can run yourself.

| Topic | Status | Related stages |
| --- | --- | --- |
| [Event Loop](event-loop.md) | ✅ | 04, 16 |
| [Browser Rendering Pipeline](browser-rendering-pipeline.md) | ✅ | 03, 16 |
| [CSS Cascade & Specificity](css-cascade.md) | ✅ | 03, 08, 15 |
| [HTTP Caching](http-caching.md) | ✅ | 01, 09, 16, 17 |
| [Efficiency in React](react-efficiency.md): debounce, memo, transitions, virtualization | ✅ | 04, 07, 16 |
| [How V8 works](v8.md): parsing, Ignition, TurboFan, hidden classes | ✅ | 04, 16 |
| [The accessibility tree & how screen readers work](accessibility-tree.md) | ✅ | 02, 07, 15 |
| [React Fiber from the source code](react-fiber.md): work loop, hooks, lanes, commit | ✅ | 07 |
| [Signals: from Knockout to the TC39 proposal](signals.md): tracking, glitches, push-pull | ✅ | 07 |
| [A module bundler from scratch](module-bundler.md): graph, runtime, tree shaking, splitting | ✅ | 09 |
| [Design systems](design-system.md): tokens, governance, versioning | ✅ | 08 |
| [State management](state-management.md): mental models, not libraries | ✅ | 07, 19 |
| [Micro-frontends](micro-frontend.md): when and when not | ✅ | 09, 18 |
| [Front-end observability](observability.md): error tracking, RUM, tracing | ✅ | 16 |
| [Internationalization (i18n)](i18n.md): `Intl`, plural rules, RTL | ✅ | 02, 03 |
| [Git from the inside](git-internals.md): objects, refs, the index, packfiles | ✅ | 05 |
| [jsdom vs a real browser](jsdom-vs-browser.md): what tests can prove | ✅ | 11, 02 |
| [The TypeScript type system](typescript-type-system.md): structural typing, erasure, soundness holes | ✅ | 12 |
| [The same-origin policy and CORS](same-origin-cors.md): preflight, credentials, `SameSite` | ✅ | 13, 14 |
| [Browser storage](browser-storage.md): quotas, eviction, the synchronous cost of IndexedDB | ✅ | 17, 16 |
| [Sessions in the browser](browser-sessions.md): `HttpOnly` cookies, tokens, JWT, and PKCE | ✅ | 14, 13 |
| [Inside `node_modules`](node-modules.md): hoisting, phantom dependencies, the pnpm store | ✅ | 06, 09 |
| [Linters and formatters from the inside](linter-internals.md): AST, visitors, scope, autofix | ✅ | 10, 12 |
| [Electron security](electron-security.md): `contextIsolation`, the sandbox, preload scripts | ✅ | 20, 13 |

Every deep dive follows this format: **opening question → mental model → detailed mechanism →
experiments → practical implications → primary sources.**
