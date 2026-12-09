# Deep Dive: jsdom vs a Real Browser, What Tests Can Prove

> Related: [11 Testing](../roadmap/11-testing.md), [02 HTML](../roadmap/02-html.md). Other deep dives:
> [Browser Rendering Pipeline](browser-rendering-pipeline.md), [The accessibility tree](accessibility-tree.md)

## Opening questions

The component tests in this repo run in jsdom and they're all green. Does that mean the components
are correct in a browser? Think about it: why does `getBoundingClientRect()` always return 0 in a
test? Why do this repo's Dialog tests have to stub `showModal()` themselves? Why does
`fireEvent.click()` call the handler but not move focus? And if a test can focus a button that's
`display: none`, what is it actually testing?

## Mental model

**jsdom is an implementation of the DOM and HTML standards in JavaScript, without a rendering
engine.** It has an element tree, events, selectors, forms, and part of the CSSOM. It does **not**
have layout, paint, compositing, or browser UI. Anything that depends on "where and how big
something is drawn on screen" can't be answered by it.

```text
                 Real browser                              jsdom
  HTML ─► DOM ─► Style ─► Layout ─► Paint ─► Composite      HTML ─► DOM ─► (partial) Style
           │       │        │                                       │          │
           └── events, focus, a11y tree, platform APIs ──┘        events   getComputedStyle
                                                                    ▲
                                  no layout: size 0, no element at point (x, y)
```

That leaves three groups of gaps:

1. **Geometry and visibility.** Size, position, scrolling, the element at a given point, and whether
   something is actually visible. Without layout, all of these are zero or missing.
2. **Platform APIs that aren't implemented.** jsdom follows the specs, but not every part of them
   has been written. Examples are `showModal()`, `scrollIntoView()`, `IntersectionObserver`,
   `matchMedia`, and the form part of `ElementInternals`.
3. **Real input.** Events created from code (`dispatchEvent`, `fireEvent`) are *untrusted*, and
   **even in a browser** such events don't trigger default actions. A real keyboard and mouse produce
   the full sequence of events: `pointerdown`, `mousedown`, the focus change, `mouseup`, `click`, and
   so on.

## Detailed mechanism

### 1. How the test runner uses jsdom

Vitest (and Jest) run tests in Node. With `environment: "jsdom"`, the runner creates one `JSDOM` per
test file, then installs `window`, `document`, `HTMLElement`, and friends as globals. Component code
doesn't know it isn't in a browser until it calls something that doesn't exist. Because the
environment is created per file, its cost is paid per file, not per test.

### 2. CSS is partly computed, layout not at all

jsdom parses `<style>` and runs the cascade for some properties, so `getComputedStyle(el).display`
and `width` (the declared value) can be read. But there's no layout step that turns `width: 200px`
into a 200-pixel box on screen. So `getBoundingClientRect()`, `offsetWidth`, `clientHeight`, and
`scrollTop` are 0, and `elementFromPoint()` isn't available. Components that compute positions
(popovers, virtual lists, tooltips) can't have their correctness tested here.

### 3. Focus and visibility without rendering

In a browser, elements that aren't rendered (`display: none`, `hidden`, inside `inert`) can't be
focused. Deciding "not rendered" needs style and layout, so jsdom skips that check. `innerText`,
whose definition depends on rendering ("text as it appears"), isn't implemented at all. A test that
checks "focus moves to button X" can pass while button X is hidden.

### 4. A stub is an assumption written as code

When an API is missing, tests create a stub. This repo does that several times:

- The `Dialog` tests replace `showModal()` and `close()` with a stub that sets the `open` attribute
  and focuses the first element.
- The `<fet-rating>` tests stub `setFormValue` and `setValidity`.
- The `useMediaQuery` test installs a fake `matchMedia`, and the `useIntersectionObserver` test
  installs a fake observer.
- `Combobox` calls `scrollIntoView?.()` with optional chaining, because jsdom doesn't have that
  method.

A stub lets the test run, but it only tests that the component **calls** the API correctly according
to your assumptions about that API. If the assumption is wrong (for example, the `showModal()` stub
focuses the first element, while the browser uses more involved autofocus rules), the test stays
green. That's why every component in `@chalidade/ui` and `@chalidade/elements` has a "Chromium
experiment" section in its docs: stubs in unit tests, real behaviour verified in a browser.

### 5. Synthetic events vs real input

Testing Library's `fireEvent.click(el)` just calls `el.dispatchEvent(new MouseEvent("click"))`. The
result: the `onClick` handler runs, but there's no `mousedown`, no focus change, and no blur on the
previous element. `fireEvent.keyDown(button, { key: "Enter" })` triggers `keydown` handlers but
doesn't produce a `click`, because browsers only run default actions for *trusted* events. That's
not just a jsdom limitation: dispatching the same event in Chromium doesn't trigger the default
action either.

`@testing-library/user-event` gets closer to real behaviour by simulating the sequence of events and
their default actions itself. But that's still a simulation based on that library's model, not a
browser.

### 6. Choosing an environment

| Environment | Good for | Can't prove |
| --- | --- | --- |
| Node without a DOM | pure logic, utils, reducers, parsers | anything about the DOM |
| jsdom / happy-dom | DOM structure, ARIA, component state, handlers | layout, visibility, real focus, missing APIs |
| Real browser (Vitest browser mode, Playwright component tests) | focus, keyboard, layout, platform APIs | integration with a real backend |
| E2E (Playwright, Cypress) | complete user flows | (slow; not suited to every state combination) |

happy-dom is a faster alternative to jsdom with the same model: a DOM without layout, and with
different API gaps. So moving tests from jsdom to happy-dom doesn't close gaps 1 and 3.

## Experiments

The same probes were run in jsdom 25.0.1 (the version this repo uses) and Chromium (headless
Playwright) in a Linux container with 4 CPUs. All numbers are real output. (`kotak` = box,
`tersembunyi` = hidden, `tampak` = visible, `rahasia` = secret, `Kirim` = Submit.)

**1. One script, two environments.**

```js
document.body.innerHTML = `
  <style>.lebar { width: 200px; height: 50px; } .sembunyi { display: none; } p { margin: 0 }</style>
  <div class="lebar" id="kotak">isi</div>
  <button class="sembunyi" id="tersembunyi">tersembunyi</button>
  <p id="teks">tampak<span class="sembunyi"> rahasia</span></p>
  <dialog id="dlg">halo</dialog>`;
// then: getBoundingClientRect, offsetWidth, getComputedStyle, focus() on the hidden button,
// innerText/textContent, elementFromPoint, typeof various APIs, attachInternals(), etc.
```

```text
probe                                 | jsdom 25       | Chromium
getBoundingClientRect().width         | 0              | 200
offsetWidth                           | 0              | 200
getComputedStyle(...).width           | 200px          | 200px
getComputedStyle(tersembunyi).display | none           | none
focus() ke elemen display:none        | tersembunyi    | body
innerText (span display:none)         | undefined      | "tampak"
textContent                           | "tampak rahasia" | "tampak rahasia"
elementFromPoint(10, 10)              | undefined      | kotak
dialog.showModal                      | undefined      | function
el.scrollIntoView                     | undefined      | function
IntersectionObserver                  | undefined      | function
ResizeObserver                        | undefined      | function
window.matchMedia                     | undefined      | function
ElementInternals.setFormValue         | undefined      | function
internals.role = ...                  | TypeError      | ok
CSS.supports                          | undefined      | function
```

(`focus() ke elemen display:none` = focus() on a display:none element.) What this shows:

- **The cascade runs, layout doesn't.** Both environments agree the declared `width` is `200px`, but
  only Chromium actually draws a 200-pixel-wide box.
- **Focusing a hidden element succeeds in jsdom**, while in Chromium focus stays on `body`. A "focus
  moves to the button" test can pass in jsdom for a button that isn't visible at all.
- **`innerText` doesn't exist in jsdom.** Code that uses it gets `undefined`, not an error, so the
  bug can slip through silently.
- **Six APIs used by components and hooks in this repo don't exist in jsdom:** `showModal`,
  `scrollIntoView`, `IntersectionObserver`, `ResizeObserver` (used by `useVirtualList`),
  `matchMedia`, and `setFormValue`. That's the list of stubs the tests have to write. ARIA on
  `ElementInternals` even exists but throws when used, which is why `<fet-rating>` has a fallback to
  attributes.

**2. Synthetic events aren't real input, in jsdom or in Chromium.**

```js
document.body.innerHTML = `<button id="b">Kirim</button><input id="i">`;
b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
i.focus(); i.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
// then in Chromium: page.mouse.click(), page.keyboard.press("Enter"), page.keyboard.press("a")
```

```text
                                     | jsdom | Chromium (event sintetis)
dispatchEvent(click): fokus          | body  | body
dispatchEvent(click): handler        | 1     | 1
dispatchEvent(keydown Enter): click? | 0     | 0
dispatchEvent(keydown a): value      | ""    | ""
event.isTrusted                      | false | false
--- input sungguhan di Chromium (Playwright mouse/keyboard)
klik mouse: fokus=b handler=1 isTrusted=true
Enter di tombol: click=1
ketik a di input: value="a"
```

(`event sintetis` = synthetic event, `fokus` = focus, `input sungguhan` = real input, `klik` =
click, `ketik` = type.) Synthetic events behave **the same** in both environments: the handler runs,
but focus doesn't move, Enter doesn't become a `click`, and the letter doesn't reach the input. The
difference only appears when input comes from the "user" (`isTrusted=true`). That's why this repo's
Combobox tests call `fireEvent.blur()` by hand, while its Chromium experiment just uses
`page.click()`.

**3. What does the environment cost?**

The `environment` time from Vitest's report, three runs in a row for each package:

```text
packages/utils        (environment: node,  1 test file)    environment 0 ms
packages/react-hooks  (environment: jsdom, 1 test file)    environment 224, 232, 235 ms
packages/elements     (environment: jsdom, 2 test files)   environment 493, 489, 492 ms
```

And the cost of Chromium through Playwright on the same machine (`page pertama` = first page,
`context+page baru` = new context and page):

```text
launch 46 ms, page pertama 38 ms, context+page baru 33 ms
launch 38 ms, page pertama 50 ms, context+page baru 33 ms
launch 40 ms, page pertama 37 ms, context+page baru 33 ms
```

jsdom takes about 230–250 ms **per test file** here, because the environment is rebuilt for every
file. Launching headless Chromium and opening a new page turns out to take only tens of
milliseconds. That doesn't mean browser mode is automatically faster: browser-based runners also
have to serve modules through a dev server and talk to a Node process, and that cost isn't measured
here. But the assumption that "a browser is always much slower than jsdom" is worth re-measuring in
your own project instead of taking it for granted.

## Practical implications

- **Test in jsdom what jsdom understands:** structure, roles and accessible names, ARIA attributes,
  state, and handlers. Querying with `getByRole` is still valuable here.
- **Don't test geometry or visibility in jsdom.** If a component depends on size or position, test
  it in a real browser.
- **Treat every stub as an assumption to verify.** Write one browser test or experiment for each
  stubbed behaviour, even if it's only one scenario.
- **Prefer `user-event` over `fireEvent`** for user interactions, and remember that both are still
  simulations. Focus, Enter submitting a form, and clicking outside are safest to test in a browser.
- **Code that uses optional APIs should survive when they're missing** (`scrollIntoView?.()`, a
  `typeof IntersectionObserver` check). That helps tests, SSR, and older browsers all at once.
- **Measure before choosing an environment for speed.** The numbers above show that jsdom's
  per-file cost isn't small.

## Primary sources

- [jsdom README: Unimplemented parts of the web platform](https://github.com/jsdom/jsdom#unimplemented-parts-of-the-web-platform)
  and [Pretending to be a visual browser](https://github.com/jsdom/jsdom#pretending-to-be-a-visual-browser)
- [Vitest: Test environment](https://vitest.dev/guide/environment) and
  [Browser mode](https://vitest.dev/guide/browser/)
- [Testing Library: `fireEvent`](https://testing-library.com/docs/dom-testing-library/api-events) and
  [`user-event`](https://testing-library.com/docs/user-event/intro)
- [DOM Standard: `isTrusted`](https://dom.spec.whatwg.org/#dom-event-istrusted) and
  [HTML Standard: focusable areas](https://html.spec.whatwg.org/multipage/interaction.html#focusable-area)
- [HTML Standard: `innerText`](https://html.spec.whatwg.org/multipage/dom.html#the-innertext-idl-attribute)
- [Playwright: Component testing](https://playwright.dev/docs/test-components)
