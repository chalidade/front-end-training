# @chalidade/ui

Accessible, *headless* React components: this package handles structure, ARIA, focus, and
keyboard following the [WAI-ARIA Authoring Practices (APG)](https://www.w3.org/WAI/ARIA/apg/),
while the look is entirely yours. Available so far: **[Tabs](#tabs)**, **[Dialog](#dialog)**,
**[Combobox](#combobox)**, and **[Menu](#menu)**. Other components will follow one at a time.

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

## Combobox

A text input with a suggestion list, following the
[APG Editable Combobox With List Autocomplete](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/)
pattern. The component **doesn't filter by itself**: you own the input text and render the
matching options, so local filtering, fuzzy search, and server requests all work the same way.

```tsx
import { Combobox, ComboboxInput, ComboboxLabel, ComboboxListbox, ComboboxOption } from "@chalidade/ui";

const [text, setText] = useState("");
const [city, setCity] = useState<string | null>(null);
const matches = CITIES.filter((c) => c.name.toLowerCase().includes(text.toLowerCase()));

<Combobox inputValue={text} onInputValueChange={setText} value={city} onValueChange={setCity}>
  <ComboboxLabel>City</ComboboxLabel>
  <ComboboxInput />
  <ComboboxListbox>
    {matches.map((c) => (
      <ComboboxOption key={c.id} value={c.id} disabled={c.closed}>{c.name}</ComboboxOption>
    ))}
  </ComboboxListbox>
</Combobox>
```

| Prop | Default | Meaning |
| --- | --- | --- |
| `value` / `onValueChange` | | the selected option (controlled), `null` when none |
| `defaultValue` | `null` | the initially selected option (uncontrolled) |
| `inputValue` / `onInputValueChange` | | the input text, used for filtering |
| `defaultInputValue` | `""` | the initial text (uncontrolled), usually the label of `defaultValue` |
| `ComboboxOption` `value`, `label`, `disabled` | | `label` is the text put into the input on selection (default: the option's text) |

| Key | Behaviour |
| --- | --- |
| typing | opens the list with no active option (manual selection) |
| <kbd>↓</kbd> / <kbd>↑</kbd> | opens the list, then next / previous option, wrapping, skipping disabled ones |
| <kbd>Alt</kbd>+<kbd>↓</kbd> / <kbd>Alt</kbd>+<kbd>↑</kbd> | opens without activating an option / closes |
| <kbd>Enter</kbd> | selects the active option. With no active option, Enter submits the form as usual |
| <kbd>Escape</kbd> | closes the list and restores the text; when already closed, clears it |
| <kbd>Tab</kbd> / blur | closes the list and restores the text to the last selection |

Styling: `[role="option"][data-active]` for the active option, `[data-state="selected"]` for the
selected one, `[data-disabled]`, and `data-state="open" | "closed"` on the input and listbox.

### Experiment: keyboard and accessibility tree in Chromium

A list of six Indonesian cities (Bekasi disabled), filtered with `includes`, in Chromium through
Playwright:

```text
Tab            fokus=combobox teks="" expanded=false aktif=- dipilih=- submit=0
ketik b        fokus=combobox teks="b" expanded=true aktif=- dipilih=- submit=0
  opsi: Bandung,Bekasi,Bogor,Surabaya
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Bandung dipilih=- submit=0
  AX: combobox "Kota" expanded=true autocomplete=list activedescendant=option "Bandung" | listbox "Kota"
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Bogor dipilih=- submit=0
ArrowDown      fokus=combobox teks="b" expanded=true aktif=Surabaya dipilih=- submit=0
Enter          fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=0
Enter lagi     fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
ketik sem      fokus=combobox teks="sem" expanded=true aktif=- dipilih=surabaya submit=1
Escape         fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
Escape lagi    fokus=combobox teks="" expanded=false aktif=- dipilih=- submit=1
klik Surabaya  fokus=combobox teks="Surabaya" expanded=false aktif=- dipilih=surabaya submit=1
```

(`fokus` = focus, `teks` = text, `aktif` = active, `dipilih` = selected, `ketik` = type, `lagi` =
again, `klik` = click.) What this shows:

- **DOM focus never leaves the input** (`fokus=combobox` on every line). The "active" option is
  only pointed to through `aria-activedescendant`, and Chromium's accessibility tree follows it to
  `option "Bandung"`. That's what a screen reader announces.
- **Bekasi is skipped** because it's disabled, and "Surabaya" shows up because the filter is
  `includes`, not `startsWith`. Filtering is entirely yours.
- **The first Enter selects, the second submits the form.** Without `preventDefault()` on
  selection, picking a city with Enter would submit the form right away, one of the most common
  combobox bugs.
- **Two-step Escape**: the first restores the text "sem" to the last selection, the second clears it.

Size of this example (Combobox + React 19, minified): gzip 70,845 bytes.

### Design decisions

- **The choice must come from the list.** Text that doesn't end in selecting an option is restored
  to the last selected label on blur or Escape. A combobox that accepts free text has different
  rules and could be added as an option later.
- **Option order is read from the DOM** when a key is pressed, not from a list registered through
  context. Options that arrive from an async request work with no extra step.
- **`mousedown` on an option is `preventDefault()`ed** so the input doesn't blur before the click
  registers.

## Menu

A button that opens a list of **actions**, following the [APG Menu Button](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/)
pattern. For a list of navigation links, use plain `<nav>` and `<a>`: `role="menu"` changes how
screen readers and the keyboard behave, and doesn't suit site navigation.

```tsx
import { Menu, MenuButton, MenuItem, MenuList } from "@chalidade/ui";

<Menu>
  <MenuButton>Actions</MenuButton>
  <MenuList>
    <MenuItem onSelect={rename}>Rename</MenuItem>
    <MenuItem disabled>Archive</MenuItem>
    <MenuItem onSelect={remove}>Delete</MenuItem>
  </MenuList>
</Menu>
```

| Prop | Default | Meaning |
| --- | --- | --- |
| `Menu` `open` / `onOpenChange` / `defaultOpen` | `false` | usually unnecessary: Menu manages itself |
| `MenuItem` `onSelect(event)` | | click, Enter, or Space. `event.preventDefault()` keeps the menu open (for example for a checkbox item) |
| `MenuItem` `disabled` | `false` | still focusable so users know the item exists, but can't be selected |

| Key | Behaviour |
| --- | --- |
| <kbd>Enter</kbd> / <kbd>Space</kbd> / <kbd>↓</kbd> on the button | opens and focuses the first item |
| <kbd>↑</kbd> on the button | opens and focuses the last item |
| <kbd>↓</kbd> / <kbd>↑</kbd> / <kbd>Home</kbd> / <kbd>End</kbd> | moves between items, wrapping at the ends |
| a letter | the next item starting with that letter (type-ahead) |
| <kbd>Enter</kbd> / <kbd>Space</kbd> on an item | selects, closes, focus returns to the button |
| <kbd>Escape</kbd> | closes, focus returns to the button |
| <kbd>Tab</kbd> / click outside | closes, focus continues to where it was going |

Styling: `[role="menu"]`, `[role="menuitem"]:focus` for the current item (hover also moves
focus), `[data-disabled]`, and `data-state="open" | "closed"` on the button and menu.

### Combobox or Menu?

Both open a list, but focus works differently. In a **Combobox**, focus stays in the input because
the user is still typing, and the active option is pointed to through `aria-activedescendant`. In a
**Menu**, nothing is typed, so DOM focus really moves to the items (roving focus). As a result, the
menu has to return focus to the button itself when it's closed with Escape or an item is selected.

### Experiment: keyboard and accessibility tree in Chromium

An "Aksi" (Actions) menu with four items (Arsipkan/Archive disabled), followed by a "Sesudah"
(After) button, in Chromium through Playwright:

```text
Tab              fokus=button:Aksi expanded=false dipilih=-
Enter            fokus=menuitem:Ubah nama expanded=true dipilih=-
  AX: menu "Aksi" → Ubah nama, Arsipkan [disabled], Duplikat, Hapus
ArrowDown        fokus=menuitem:Arsipkan expanded=true dipilih=-
Enter (disabled) fokus=menuitem:Arsipkan expanded=true dipilih=-
h                fokus=menuitem:Hapus expanded=true dipilih=-
Spasi            fokus=button:Aksi expanded=false dipilih=Hapus
Spasi (tombol)   fokus=menuitem:Ubah nama expanded=true dipilih=Hapus
d                fokus=menuitem:Duplikat expanded=true dipilih=Hapus
Escape           fokus=button:Aksi expanded=false dipilih=Hapus
ArrowUp          fokus=menuitem:Hapus expanded=true dipilih=Hapus
Tab              fokus=button:Sesudah expanded=false dipilih=Hapus
klik luar        fokus=button:Sesudah expanded=false dipilih=Hapus
```

(`fokus` = focus, `dipilih` = selected, `Spasi` = Space, `tombol` = button, `klik luar` = click
outside. Items: Ubah nama = Rename, Arsipkan = Archive, Duplikat = Duplicate, Hapus = Delete.) What
this shows:

- **The menu is named by its button** (`menu "Aksi"`), and the disabled item stays in the
  accessibility tree marked `disabled`. Screen reader users know the action exists, it's just
  unavailable right now.
- **Enter on a disabled item does nothing**, and the menu stays open.
- **Type-ahead**: `h` from "Arsipkan" jumps straight to "Hapus", `d` from "Ubah nama" to "Duplikat".
- **Escape and selecting an item return focus to the button**, while Tab and clicking outside
  don't pull focus back.

Size of this example (Menu + React 19, minified): gzip 70,483 bytes.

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
DOM when the dialog closes? For
[`Combobox.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Combobox.tsx):
why does focus stay in the input with options pointed to through `aria-activedescendant`, instead
of focusing them directly? What breaks if `mousedown` on an option isn't `preventDefault()`ed? For
[`Menu.tsx`](https://github.com/chalidade/front-end-training/blob/main/packages/ui/src/Menu.tsx):
why is the item to focus kept in a ref and only focused in `useEffect`, instead of right when the
button is pressed? Add a `MenuItemCheckbox` (`role="menuitemcheckbox"`) with its tests.
