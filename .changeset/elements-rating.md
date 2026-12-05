---
"@chalidade/elements": minor
---

`<fet-rating>`: input rating form-associated lewat `ElementInternals`. Ikut `FormData`, validasi `required` (`valueMissing`), `form.reset()` ke atribut `value`, `<fieldset disabled>`, `<label for>`, dan pemulihan state. Semantik `role="slider"` dan `aria-value*` dipasang lewat `ElementInternals` (fallback ke atribut di lingkungan lama), keyboard panah/Home/End/angka/Backspace, event `input` dan `change`, styling lewat `::part()` dan custom properties. Didaftarkan lewat `defineFetRating()`.
