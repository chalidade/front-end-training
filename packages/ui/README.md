# @chalidade/ui

Komponen React aksesibel dan headless sesuai [WAI-ARIA APG](https://www.w3.org/WAI/ARIA/apg/).
Paket ini mengurus ARIA, fokus, dan keyboard; tampilannya milikmu lewat `className` dan `data-state`.

```tsx
import { Tab, TabList, TabPanel, Tabs } from "@chalidade/ui";

<Tabs defaultValue="akun" activation="manual">
  <TabList aria-label="Pengaturan">
    <Tab value="akun">Akun</Tab>
    <Tab value="billing">Billing</Tab>
  </TabList>
  <TabPanel value="akun">…</TabPanel>
  <TabPanel value="billing">…</TabPanel>
</Tabs>
```

- Komponen saat ini: **Tabs**, **Dialog** (di atas `<dialog>` + `showModal()`), **Combobox**
  (autocomplete list, filter milikmu), dan **Menu** (menu button, roving focus, type-ahead).
- Panah kiri/kanan (atau atas/bawah untuk `orientation="vertical"`), Home/End, roving tabindex.
- `activation`: `automatic` (panah langsung memilih) atau `manual` (Enter/Spasi yang memilih).
- Controlled (`value` + `onValueChange`) atau uncontrolled (`defaultValue`).

Dokumentasi lengkap: https://chalidade.github.io/front-end-training/toolkit/ui
