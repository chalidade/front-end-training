# @chalidade/elements

Dependency-free Web Components that add accessible behaviour to plain HTML. They work on any page
(static HTML, Astro, Rails, WordPress, or inside React/Vue) without a framework. The first component
is **`<fet-tabs>`**, the Web Component version of
[Tabs in `@chalidade/ui`](/en/toolkit/ui#tabs). The second is **`<fet-rating>`**, a rating input
that takes part in forms through `ElementInternals`.

```bash
pnpm add @chalidade/elements
# or
npm install @chalidade/elements
```

::: warning Not yet published
This package isn't on npm yet. For now, copy the source from
[GitHub](https://github.com/chalidade/front-end-training/tree/main/packages/elements/src).
:::

::: tip Try the exercise first
`<fet-tabs>` and `<fet-rating>` are the Basic and Intermediate practice projects in
[15 Web Components](/en/roadmap/15-web-components). Try building them yourself first, then compare
with this package's source.
:::

## An "HTML web component", not a widget

Many Web Components render all their content themselves inside a shadow DOM. `<fet-tabs>`
deliberately doesn't: **the markup is yours**, and the element only adds behaviour once JavaScript
runs. This approach is often called *HTML web components*.

```html
<fet-tabs value="account">
  <div role="tablist" aria-label="Settings">
    <button data-tab="account">Account</button>
    <button data-tab="billing">Billing</button>
    <button data-tab="notes" disabled>Notes</button>
  </div>
  <section data-panel="account">…</section>
  <section data-panel="billing">…</section>
  <section data-panel="notes">…</section>
</fet-tabs>

<script type="module">
  import { defineFetTabs } from "@chalidade/elements";
  defineFetTabs(); // or defineFetTabs("app-tabs") for another name
</script>
```

What you get:

- **Useful before JavaScript runs.** Without JS (or when JS fails to load), every panel stays
  visible and readable. That's *progressive enhancement*.
- **Plain styling.** No shadow DOM, so global CSS and design tokens apply directly. Use
  `[role="tab"][data-state="active"]` as in `@chalidade/ui`.
- **Server-rendered.** The HTML can come from any server, with no hydration.

## API

| Attribute / property | Default | Meaning |
| --- | --- | --- |
| `value` | first non-disabled tab | the active tab; change it via the attribute or `el.value = "…"` |
| `activation` | `automatic` | `manual`: arrows only move focus, Enter/Space selects |
| `orientation` | `horizontal` | `vertical`: up/down arrows and `aria-orientation="vertical"` |

| Event | When |
| --- | --- |
| `change` | the user picks another tab (click or arrow). `event.detail.value` holds the new tab. Setting `el.value` from code doesn't fire it, just like `input.value`. |

The keyboard behaviour matches [Tabs in `@chalidade/ui`](/en/toolkit/ui#keyboard): wrapping
arrows, <kbd>Home</kbd>/<kbd>End</kbd>, disabled tabs skipped, and a single <kbd>Tab</kbd> skips
the whole tablist (roving tabindex). Tabs and panels added later (for example from `fetch`) are
picked up through a `MutationObserver`.

The package doesn't register any element when imported. Call `defineFetTabs()` once; calling it
again is safe.

## Experiment: before and after the upgrade

The same page opened in Chromium (Playwright). The accessibility tree was captured before and after
calling `defineFetTabs()`.

```text
--- sebelum defineFetTabs()
panel terlihat: akun,billing,catatan
- button "sebelum"
- tablist "Pengaturan":
  - button "Akun"
  - button "Billing"
  - button "Catatan"
- text: Isi akun Isi billing Isi catatan
- button "sesudah"
--- sesudah defineFetTabs()
panel terlihat: billing
- button "sebelum"
- tablist "Pengaturan":
  - tab "Akun"
  - tab "Billing" [selected]
  - tab "Catatan"
- tabpanel "Billing": Isi billing
- button "sesudah"
Tab        fokus=tab:Billing
ArrowRight fokus=tab:Catatan
ArrowRight fokus=tab:Akun
Tab        fokus=tabpanel:Isi akun
Tab        fokus=button:sesudah
```

(`sebelum`/`sesudah` = before/after, `panel terlihat` = visible panels, `fokus` = focus.) Before
the upgrade, the page is intact: three buttons and all the content are readable. After the upgrade,
the buttons become `tab`s, only the active panel is visible, and <kbd>Tab</kbd> goes straight to
the active tab (`Billing`, from the `value` attribute), not the first one.

**Size.** Minified esbuild bundles:

```text
<fet-tabs> alone                        2,869 bytes, gzip 1,206 bytes
@chalidade/ui Tabs example + React 19   225,542 bytes, gzip 69,889 bytes
```

That comparison isn't fair to an app that already uses React, since it has already paid for React.
But for a page that only needs one interactive widget (a blog, docs, a marketing page), the
difference between ~1 KB and ~70 KB is real.

## `<fet-rating>`: a form input via ElementInternals

The second component is a rating input that **takes part in forms like a regular `<input>`**. It's
a reference solution for the Intermediate practice project in
[15 Web Components](/en/roadmap/15-web-components).

```html
<form>
  <label for="score">Course rating</label>
  <fet-rating id="score" name="score" value="2" required>
    <!-- optional fallback for pages without JS -->
    <select name="score"><option>1</option><option selected>2</option>…</select>
  </fet-rating>
  <button>Submit</button>
</form>

<script type="module">
  import { defineFetRating } from "@chalidade/elements";
  defineFetRating();
</script>
```

`static formAssociated = true` and `this.attachInternals()` make the browser treat the element as
a real form control:

| Form feature | Via |
| --- | --- |
| value in `FormData` and on submit | `internals.setFormValue()`, empty (`null`) when unset |
| `required` blocks submit, `:invalid`, `validationMessage` | `internals.setValidity({ valueMissing: true }, message)` |
| `form.reset()` goes back to the `value` attribute | `formResetCallback()` |
| `<fieldset disabled>` | `formDisabledCallback()` |
| autofill/history (back-forward) | `formStateRestoreCallback()` |
| `<label for>` provides the name and moves focus | automatic for form-associated elements |
| `role="slider"`, `aria-valuenow`, `aria-valuetext` | `internals.role`, `internals.ariaValueNow`, … without writing attributes |

| Attribute / property | Default | Meaning |
| --- | --- | --- |
| `value` | `0` | the **initial** value (used again on reset). The `el.value` property is the current value, like `<input>` |
| `max` | `5` | number of stars |
| `name`, `required`, `disabled`, `readonly` | | same as a regular input |
| `required-message` | `Pilih salah satu nilai.` | validation message when `required` and empty |

Keyboard: <kbd>→</kbd>/<kbd>↑</kbd> up, <kbd>←</kbd>/<kbd>↓</kbd> down (never to empty),
<kbd>Home</kbd>/<kbd>End</kbd>, digits <kbd>1</kbd>–<kbd>9</kbd> jump directly, and
<kbd>Backspace</kbd>/<kbd>Delete</kbd> clear (unless `required`). Clicking the active star also
clears. The `input` and `change` (`event.detail.value`) events only come from the user. Style it
with `::part(star)`, `::part(filled)`, `--fet-rating-color`, `--fet-rating-empty`, and
`:state(disabled)`.

### Experiment: a real form in Chromium

The page above (plus a `<fet-rating name="lain" value="4">` inside a `<fieldset>`) opened in
Chromium 158 through Playwright:

```text
sebelum define  FormData = [["nilai","2"]]                  ← from the fallback <select>
sesudah define  FormData = [["nilai","2"],["lain","4"]]     ← fallback select disabled
AX: slider "Nilai kursus" value="2" valuemin=0 valuemax=5   ← name from <label for>
attr di elemen: id,name,value,required,tabindex             ← no role/aria written to the DOM
klik label -> fokus: nilai
End, ArrowLeft      FormData = [["nilai","4"],["lain","4"]]
Backspace (required) value = 4
value=0, requestSubmit: {"sent":false,"valid":false,"msg":"Pilih salah satu nilai.","invalid":"nilai"}
form.reset()        FormData = [["nilai","2"],["lain","4"]]
fieldset disabled   FormData = [["nilai","2"]] | r2 :disabled = true
```

(`sebelum`/`sesudah` = before/after, `attr di elemen` = attributes on the element, `klik label`
= click the label, `fokus` = focus.) The interesting part: **there isn't a single ARIA attribute
in the DOM**, yet Chromium's accessibility tree still sees a slider named "Nilai kursus" with a
value of 2 out of 5. Those are `ElementInternals` default semantics. If you write
`aria-valuetext="two stars"` on the element, your attribute wins. A form with an empty rating isn't
submitted (`sent: false`), exactly like `<input required>`.

Size: the minified `<fet-rating>` bundle alone is 5,096 bytes, gzip 2,051 bytes.

## Design decisions

- **`<fet-tabs>` without shadow DOM, `<fet-rating>` with it.** Tabs have meaningful markup (your
  buttons and panels), so they only need behaviour added. A rating has no markup worth keeping:
  the stars are decoration (`aria-hidden`) in a shadow root, while the semantics live on the host
  through `ElementInternals`, so there are no cross-root ARIA relationships.
- **Why no shadow DOM for Tabs.** Shadow DOM is useful for widgets whose content must be isolated, but it makes
  outside styling and cross-root ARIA relationships harder (`aria-controls` can't point to an id in
  another shadow root). See the [Accessibility tree deep dive](/en/deep-dives/accessibility-tree).
- **`data-tab`/`data-panel` attributes, not order.** Tabs and panels are paired explicitly, so you
  can arrange the markup freely.
- **SSR-safe.** The module can be imported in Node without `HTMLElement`; only `defineFetTabs()`
  needs a browser.

## Related concepts

[15 Web Components](/en/roadmap/15-web-components) (custom elements, lifecycle),
[02 HTML](/en/roadmap/02-html) (ARIA, keyboard), and
[`@chalidade/ui`](/en/toolkit/ui) (the React version of the same component).

## Learn from the source

Suggested exercise: read
[`FetTabs.ts`](https://github.com/chalidade/front-end-training/blob/main/packages/elements/src/FetTabs.ts),
then answer these before looking at the tests. Why does the `MutationObserver` only watch
`childList`, not attributes? Why does `defineFetTabs` register a new subclass instead of `FetTabs`
itself?

Then [`FetRating.ts`](https://github.com/chalidade/front-end-training/blob/main/packages/elements/src/FetRating.ts):
why does the `value` attribute stop overriding the value once the user picks one (the `#dirty`
flag)? Why `setFormValue(null)` when empty instead of `"0"`? What happens in browsers that don't
support ARIA on `ElementInternals` yet?
