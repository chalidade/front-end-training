# @chalidade/elements

Web Components tanpa dependensi yang menambah perilaku aksesibel ke HTML biasa (progressive
enhancement).

## `<fet-tabs>`

Tanpa shadow DOM: markup dan CSS tetap milikmu.

```html
<fet-tabs value="akun">
  <div role="tablist" aria-label="Pengaturan">
    <button data-tab="akun">Akun</button>
    <button data-tab="billing">Billing</button>
  </div>
  <section data-panel="akun">…</section>
  <section data-panel="billing">…</section>
</fet-tabs>

<script type="module">
  import { defineFetTabs } from "@chalidade/elements";
  defineFetTabs();
</script>
```

- Sebelum JavaScript jalan, semua panel tetap terlihat dan bisa dibaca.
- Setelah upgrade: role dan ARIA, roving tabindex, panah/Home/End, `activation="manual"`,
  `orientation="vertical"`, dan event `change` (`event.detail.value`).
- Sekitar 1,2 KB gzip, tanpa dependensi.

Dokumentasi lengkap: https://chalidade.github.io/front-end-training/toolkit/elements

## `<fet-rating>`

Input rating yang ikut form seperti `<input>` biasa, lewat `ElementInternals`
(form-associated custom element).

```html
<form>
  <label for="nilai">Nilai kursus</label>
  <fet-rating id="nilai" name="nilai" max="5" required></fet-rating>
</form>

<script type="module">
  import { defineFetRating } from "@chalidade/elements";
  defineFetRating();
</script>
```

- Ikut `FormData`, `required` (form tidak terkirim kalau kosong), `form.reset()`,
  `<fieldset disabled>`, dan `<label for>`.
- `role="slider"` dan `aria-value*` lewat `ElementInternals`, tanpa menulis atribut ke DOM.
- Panah, Home/End, angka, Backspace untuk mengosongkan, dan event `input`/`change`.
