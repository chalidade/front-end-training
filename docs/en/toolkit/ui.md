# @chalidade/ui

Accessible, *headless* React components: this package handles structure, ARIA, focus, and
keyboard following the [WAI-ARIA Authoring Practices (APG)](https://www.w3.org/WAI/ARIA/apg/),
while the look is entirely yours. Available so far: **[Tabs](#tabs)** and **[Dialog](#dialog)**.
Other components (Combobox, Menu, …) will follow one at a time.

```bash
pnpm add @chalidade/ui
# or
npm install @chalidade/ui
```

::: warning Not yet published
This package isn't on npm yet. For now, copy the source from
[GitHub](https://github.com/chalidade/front-end-training/tree/main/packages/ui/src).
:::

## Why headless?

The hard part of a component like Tabs isn't how it looks but how it behaves: ids linking each tab
to its panel, *roving tabindex*, arrows that wrap, disabled tabs, and automatic versus manual
activation. That behaviour is the same in every design system, while the look differs. So this
package writes only the shared part, and styling goes through `className` and `data-*` attributes.
Radix, React Aria, and Headless UI use the same approach.

## Tabs

```tsx
import { Tab, TabList, TabPanel, Tabs } from "@chalidade/ui";

<Tabs defaultValue="account">
  <TabList aria-label="Settings">
    <Tab value="account">Account</Tab>
    <Tab value="billing">Billing</Tab>
    <Tab value="notes" disabled>Notes</Tab>
  </TabList>
  <TabPanel value="account">…</TabPanel>
  <TabPanel value="billing">…</TabPanel>
  <TabPanel value="notes">…</TabPanel>
</Tabs>
```

| `<Tabs>` prop | Default | Meaning |
| --- | --- | --- |
| `value` / `onValueChange` | | controlled mode |
| `defaultValue` | `""` | initially active tab (uncontrolled) |
| `orientation` | `"horizontal"` | `"vertical"` uses up/down arrows and `aria-orientation="vertical"` |
| `activation` | `"automatic"` | `"manual"`: arrows only move focus, Enter/Space selects |

Every component passes other HTML props (`className`, `style`, handlers) to its underlying element.

### Keyboard

| Key | Behaviour |
| --- | --- |
| <kbd>Tab</kbd> | moves into the **active** tab (not the first one), then the panel, then out |
| <kbd>→</kbd> / <kbd>←</kbd> (vertical: <kbd>↓</kbd> / <kbd>↑</kbd>) | next / previous tab, wrapping at the ends, skipping disabled tabs |
| <kbd>Home</kbd> / <kbd>End</kbd> | first / last tab |
| <kbd>Enter</kbd> / <kbd>Space</kbd> | selects the focused tab (useful in `manual` mode) |

Use `activation="manual"` when opening a panel is expensive, for example when it fires a request.
In automatic mode, pressing an arrow three times means three requests.

### Styling

Every tab and panel has `data-state="active"` or `"inactive"`, and `TabList` has
`data-orientation`. An example with [`@chalidade/tokens`](/en/toolkit/tokens):

```css
[role="tablist"] { display: flex; gap: var(--fet-space-1); border-bottom: 1px solid var(--fet-theme-border); }
[role="tab"] { padding: var(--fet-space-2) var(--fet-space-3); color: var(--fet-theme-fg-muted); background: none; border: 0; border-bottom: 2px solid transparent; }
[role="tab"][data-state="active"] { color: var(--fet-theme-fg); border-bottom-color: var(--fet-theme-primary); }
[role="tab"]:focus-visible, [role="tabpanel"]:focus-visible { outline: 2px solid var(--fet-theme-focus-ring); outline-offset: 2px; }
[role="tablist"][data-orientation="vertical"] { flex-direction: column; border-bottom: 0; }
```

Using `[role="tab"][data-state="active"]` instead of an `.active` class has a nice side effect: if
the ARIA is wrong, the styling is wrong too, so accessibility bugs show up visually.

### Experiment: a real keyboard in Chromium

The component was bundled with esbuild and run in Chromium (Playwright), with "sebelum" (before)
and "sesudah" (after) buttons around it. Focus starts on the "before" button, then keys are pressed
in order.

```text
--- automatic
Tab        fokus=tab:Akun               terpilih=Akun
ArrowRight fokus=tab:Billing            terpilih=Billing
ArrowRight fokus=tab:Catatan            terpilih=Catatan
Enter      fokus=tab:Catatan            terpilih=Catatan
Tab        fokus=tabpanel:Isi catatan   terpilih=Catatan
Tab        fokus=button:sesudah         terpilih=Catatan
--- manual
Tab        fokus=tab:Akun               terpilih=Akun
ArrowRight fokus=tab:Billing            terpilih=Akun
ArrowRight fokus=tab:Catatan            terpilih=Akun
Enter      fokus=tab:Catatan            terpilih=Catatan
Tab        fokus=tabpanel:Isi catatan   terpilih=Catatan
Tab        fokus=button:sesudah         terpilih=Catatan
```

(`fokus` = focused, `terpilih` = selected.) What this shows:

- **A single <kbd>Tab</kbd> skips the whole tablist.** Thanks to *roving tabindex* (only the active
  tab has `tabIndex=0`), keyboard users don't have to press Tab three times to get past three tabs.
- **Manual mode separates focus from selection.** Focus moves, but the panel only changes after
  <kbd>Enter</kbd>. Enter works with no extra code because each tab is a `<button>`.
- **The panel is in the Tab order**, so keyboard users reach its content directly, as in the APG
  example.

The accessibility tree a screen reader sees (Playwright's `ariaSnapshot`):

```text
- button "sebelum"
- tablist "Pengaturan":
  - tab "Akun" [selected]
  - tab "Billing"
  - tab "Catatan"
- tabpanel "Akun": Isi akun
- button "sesudah"
```

The panel gets its name "Akun" from `aria-labelledby` pointing at its tab. Inactive panels don't
appear at all because of the `hidden` attribute.

### Design decisions

- **Inactive panels stay mounted** (`hidden`, not removed), so form input and scroll position
  survive switching tabs. If a panel is heavy, render its content conditionally inside `TabPanel`.
- **Tab order is read from the DOM** when a key is pressed, not from a list registered through
  context. Less code, and conditionally rendered tabs still come out in the right order.
- **No RTL support yet** for arrow direction. On a `dir="rtl"` page, the right arrow still goes to
  the next tab in the DOM. See the [i18n deep dive](/en/deep-dives/i18n) for why that matters.

## Dialog

A modal dialog following the [APG Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
pattern, built on the native `<dialog>` element and `showModal()`.

```tsx
import { Dialog, DialogClose, DialogDescription, DialogTitle } from "@chalidade/ui";

const [open, setOpen] = useState(false);

<button onClick={() => setOpen(true)}>Delete project</button>
<Dialog open={open} onOpenChange={setOpen}>
  <DialogTitle>Delete project?</DialogTitle>
  <DialogDescription>This can't be undone.</DialogDescription>
  <DialogClose>Cancel</DialogClose>
  <button onClick={remove}>Delete</button>
</Dialog>
```

| `<Dialog>` prop | Default | Meaning |
| --- | --- | --- |
| `open` / `onOpenChange` | required | always controlled: the dialog only opens or closes through your state |
| `closeOnBackdropClick` | `true` | turn off for dialogs with long forms, so a stray click doesn't lose input |
| `lockScroll` | `true` | stop the page behind from scrolling |

`DialogTitle` is required because it becomes the dialog's accessible name. `DialogDescription` is
optional. The dialog's content is only rendered while it's open. Style it with
`dialog[data-state="open"]` and the `::backdrop` pseudo-element.

### Why native `<dialog>`?

`showModal()` gives you what used to be painful to write by hand: content outside the dialog
becomes **inert** (it can't be focused, clicked, or read by screen readers), the dialog renders in
the **top layer** (no portal or z-index needed), initial focus moves inside, and Escape fires a
`cancel` event. This component only adds what's missing:

- **React state is in charge.** Escape and `<form method="dialog">` normally close the dialog
  directly in the DOM. The component prevents that and calls `onOpenChange(false)` instead, so React
  state and the DOM never disagree.
- **ARIA labels** from `DialogTitle` and `DialogDescription`.
- **Backdrop clicks**: a click on the backdrop registers as a click on the `<dialog>` element
  outside its box.
- **Scroll lock** and **focus returning to the trigger** when the dialog closes.

### Experiment: focus, inert, and Escape in Chromium

The page has a "Hapus proyek" (delete project) button, a link, and 3000px of content. The dialog
has one input and two buttons.

```text
buka          open=true fokus=input:Ketik nama proyek overflow=hidden
Tab x5        button:Batal → button:Hapus → body → input:Ketik nama proyek → button:Batal
AX tree       dialog:Hapus proyek?, textbox:Ketik nama proyek, button:Batal, button:Hapus
elemen di titik tautan belakang: dialog
scrollY setelah wheel: 0
Escape        open=false fokus=button:Hapus proyek
buka lagi     open=true
klik backdrop open=false fokus=button:Hapus proyek
```

(`buka` = open, `fokus` = focus, `buka lagi` = open again, `klik backdrop` = backdrop click,
`elemen di titik tautan belakang` = element at the background link's position.) What this shows:

- **Focus never reaches the button and link behind the dialog.** After the last button, focus
  briefly goes to `body` (in a real browser: the address bar), then comes back inside the dialog.
  That's standard `showModal()` behaviour: users can still leave to the browser UI, but not to the
  content behind the dialog.
- **Chromium's accessibility tree contains only the dialog** (read via CDP
  `Accessibility.getFullAXTree`). Interestingly, Playwright's `ariaSnapshot` still lists the button
  and link behind it, because Playwright computes its own tree. Testing tools don't always see what
  screen readers see.
- **A click on the background link hits the `<dialog>`**, not the link, and the page doesn't scroll.
- **Escape and backdrop clicks close the dialog** and focus returns to the "Hapus proyek" button.

### Design decisions

- **Always controlled.** A dialog is almost always opened by something outside it (a button, an
  API response), so its state really belongs to the parent.
- **No `DialogTrigger`.** The opening button is your own plain `<button>`. Focus returns to whatever
  was focused when the dialog opened.
- **Modal only.** Non-modal dialogs (`show()`) are rarely needed and have different focus rules.

## Related concepts

[02 HTML](/en/roadmap/02-html) (semantics, ARIA, keyboard),
[07 Framework](/en/roadmap/07-framework) (compound components, controlled vs uncontrolled), and the
[Design system deep dive](/en/deep-dives/design-system) (headless vs styled).

## Learn from the source

Suggested exercise: read
[`Tabs.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Tabs.tsx),
then answer these before looking at the tests. Why does the active tab, not the first tab, get
`tabIndex=0`? What breaks if `Tab` renders as `<div role="tab">` instead of `<button>`? Add
`dir="rtl"` support, then write its tests. For
[`Dialog.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Dialog.tsx):
why is the `cancel` event `preventDefault()`ed? What happens if the trigger button is gone from the
DOM when the dialog closes?
