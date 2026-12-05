/**
 * `<fet-rating>`: input rating (bintang) yang ikut form seperti `<input>` biasa, lewat
 * `ElementInternals` (form-associated custom element).
 *
 * ```html
 * <form>
 *   <label for="nilai">Nilai kursus</label>
 *   <fet-rating id="nilai" name="nilai" max="5" required></fet-rating>
 *   <button>Kirim</button>
 * </form>
 * ```
 *
 * Yang didapat dari `ElementInternals`:
 * - `FormData` berisi `nilai=4`, ikut `form.reset()`, `<fieldset disabled>`, dan validasi
 *   `required` (form tidak terkirim kalau masih kosong).
 * - `<label for>` bekerja, dan semantik default (`role="slider"`, `aria-valuenow`, …) dipasang
 *   tanpa menulis atribut ke elemen, jadi atribut `aria-*` milik pemakai tetap menang.
 */

export interface FetRatingChangeDetail {
  value: number;
}

const Base = (typeof HTMLElement === "undefined" ? class {} : HTMLElement) as typeof HTMLElement;

const STYLE = `
:host { display: inline-flex; gap: 0.125em; font-size: 1.5em; line-height: 1; cursor: pointer; user-select: none; }
:host([hidden]) { display: none; }
:host(:focus-visible) { outline: 2px solid var(--fet-rating-focus, currentColor); outline-offset: 2px; border-radius: 4px; }
:host(:state(disabled)) { cursor: not-allowed; opacity: 0.5; }
:host(:state(readonly)) { cursor: default; }
[part~="star"] { color: var(--fet-rating-empty, #9ca3af); }
[part~="filled"] { color: var(--fet-rating-color, #b45309); }
`;

export class FetRating extends Base {
  static formAssociated = true;
  static observedAttributes = ["value", "max", "required", "disabled", "readonly", "required-message"];

  #internals: ElementInternals;
  #value = 0;
  /** Seperti `<input>`: setelah pengguna mengubah nilai, atribut `value` tidak lagi menimpa. */
  #dirty = false;
  #formDisabled = false;
  #stars: HTMLSpanElement[] = [];
  #ariaFallback = false;
  #ownedAttrs = new Set<string>();

  constructor() {
    super();
    this.#internals = this.attachInternals();
    this.attachShadow({ mode: "open" }).innerHTML = `<style>${STYLE}</style><span part="stars" aria-hidden="true"></span>`;
  }

  // --- API mirip <input> ---------------------------------------------------------------

  /** Nilai sekarang, 0 sampai `max`. 0 berarti belum diisi. Mengubahnya tidak memicu event. */
  get value(): number {
    return this.#value;
  }
  set value(next: number) {
    this.#dirty = true;
    this.#setValue(next);
  }

  /** Nilai awal dari atribut `value`, dipakai lagi saat `form.reset()`. */
  get defaultValue(): number {
    return toInt(this.getAttribute("value"), 0);
  }
  set defaultValue(next: number) {
    this.setAttribute("value", String(next));
  }

  get max(): number {
    return Math.max(1, toInt(this.getAttribute("max"), 5));
  }
  set max(next: number) {
    this.setAttribute("max", String(next));
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }
  get required(): boolean {
    return this.hasAttribute("required");
  }
  set required(next: boolean) {
    this.toggleAttribute("required", next);
  }
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  set disabled(next: boolean) {
    this.toggleAttribute("disabled", next);
  }
  get readOnly(): boolean {
    return this.hasAttribute("readonly");
  }
  set readOnly(next: boolean) {
    this.toggleAttribute("readonly", next);
  }

  get form(): HTMLFormElement | null {
    return this.#internals.form;
  }
  get labels(): NodeList {
    return this.#internals.labels;
  }
  get validity(): ValidityState {
    return this.#internals.validity;
  }
  get validationMessage(): string {
    return this.#internals.validationMessage;
  }
  get willValidate(): boolean {
    return this.#internals.willValidate;
  }
  checkValidity(): boolean {
    return this.#internals.checkValidity();
  }
  reportValidity(): boolean {
    return this.#internals.reportValidity();
  }

  // --- Lifecycle -----------------------------------------------------------------------

  connectedCallback(): void {
    // Konten fallback (misalnya <select name="nilai"> untuk halaman tanpa JS) tidak di-slot,
    // jadi tidak terlihat. Matikan supaya nilainya tidak ikut terkirim dua kali.
    for (const control of this.querySelectorAll<HTMLElement>("input, select, textarea, button")) {
      control.setAttribute("disabled", "");
    }
    this.addEventListener("click", this.#onClick);
    this.addEventListener("keydown", this.#onKeyDown);
    this.#render();
  }

  disconnectedCallback(): void {
    this.removeEventListener("click", this.#onClick);
    this.removeEventListener("keydown", this.#onKeyDown);
  }

  attributeChangedCallback(name: string): void {
    if (name === "value" && !this.#dirty) {
      this.#setValue(this.defaultValue);
      return;
    }
    if (name === "max" && this.#value > this.max) {
      this.#setValue(this.max);
      return;
    }
    this.#render();
  }

  // Dipanggil browser karena `formAssociated = true`.
  formResetCallback(): void {
    this.#dirty = false;
    this.#setValue(this.defaultValue);
  }
  formDisabledCallback(disabled: boolean): void {
    this.#formDisabled = disabled;
    this.#render();
  }
  formStateRestoreCallback(state: string | File | FormData | null): void {
    if (typeof state === "string") {
      this.#dirty = true;
      this.#setValue(toInt(state, 0));
    }
  }

  // --- Internal ------------------------------------------------------------------------

  get #inactive(): boolean {
    return this.disabled || this.#formDisabled;
  }

  #setValue(next: number): void {
    const clamped = Math.min(this.max, Math.max(0, Math.round(Number.isFinite(next) ? next : 0)));
    this.#value = clamped;
    this.#render();
  }

  #render(): void {
    const value = this.#value;
    const max = this.max;
    const internals = this.#internals;

    // Nilai form: kosong (tidak ada di FormData) kalau belum diisi, sama seperti radio.
    internals.setFormValue(value > 0 ? String(value) : null, String(value));
    if (this.required && value === 0) {
      internals.setValidity(
        { valueMissing: true },
        this.getAttribute("required-message") ?? "Pilih salah satu nilai.",
      );
    } else {
      internals.setValidity({});
    }

    // Semantik default. Atribut role/aria-* yang ditulis pemakai di elemen tetap menang.
    this.#aria("role", "role", "slider");
    this.#aria("ariaValueMin", "aria-valuemin", "0");
    this.#aria("ariaValueMax", "aria-valuemax", String(max));
    this.#aria("ariaValueNow", "aria-valuenow", String(value));
    this.#aria("ariaValueText", "aria-valuetext", value === 0 ? "belum diisi" : `${value} dari ${max}`);
    this.#aria("ariaRequired", "aria-required", String(this.required));
    this.#aria("ariaReadOnly", "aria-readonly", String(this.readOnly));
    this.#aria("ariaDisabled", "aria-disabled", String(this.#inactive));
    toggleState(internals, "disabled", this.#inactive);
    toggleState(internals, "readonly", this.readOnly);

    if (this.#inactive) this.removeAttribute("tabindex");
    else if (!this.hasAttribute("tabindex")) this.setAttribute("tabindex", "0");

    const container = this.shadowRoot?.querySelector('[part="stars"]');
    if (!container) return;
    while (this.#stars.length < max) {
      const star = document.createElement("span");
      star.textContent = "★";
      star.dataset.value = String(this.#stars.length + 1);
      container.append(star);
      this.#stars.push(star);
    }
    while (this.#stars.length > max) this.#stars.pop()?.remove();
    for (const [i, star] of this.#stars.entries()) {
      star.setAttribute("part", i < value ? "star filled" : "star");
    }
  }

  /**
   * Pasang semantik lewat ElementInternals. Di lingkungan yang belum mendukung ARIA di
   * ElementInternals (browser lama, jsdom), jatuh ke atribut di elemen, tapi hanya untuk atribut
   * yang ditulis komponen ini sendiri, supaya atribut milik pemakai tidak tertimpa.
   */
  #aria(prop: "role" | `aria${string}`, attr: string, value: string): void {
    if (this.#ariaFallback) {
      if (!this.hasAttribute(attr) || this.#ownedAttrs.has(attr)) {
        this.#ownedAttrs.add(attr);
        this.setAttribute(attr, value);
      }
      return;
    }
    try {
      (this.#internals as unknown as Record<string, string>)[prop] = value;
    } catch {
      this.#ariaFallback = true;
      this.#aria(prop, attr, value);
    }
  }

  #commit(next: number): void {
    const before = this.#value;
    this.#dirty = true;
    this.#setValue(next);
    if (this.#value === before) return;
    this.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    this.dispatchEvent(
      new CustomEvent<FetRatingChangeDetail>("change", { detail: { value: this.#value }, bubbles: true }),
    );
  }

  #onClick = (event: MouseEvent): void => {
    if (this.#inactive || this.readOnly) return;
    const star = event.composedPath().find((node) => node instanceof HTMLElement && node.dataset.value);
    if (!(star instanceof HTMLElement)) return;
    const picked = toInt(star.dataset.value, 0);
    // Klik bintang yang sedang aktif mengosongkan nilai, kecuali `required`.
    this.#commit(picked === this.#value && !this.required ? 0 : picked);
  };

  #onKeyDown = (event: KeyboardEvent): void => {
    if (this.#inactive || this.readOnly || event.altKey || event.ctrlKey || event.metaKey) return;
    const value = this.#value;
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = value + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(1, value - 1);
    else if (event.key === "Home") next = 1;
    else if (event.key === "End") next = this.max;
    else if ((event.key === "Backspace" || event.key === "Delete") && !this.required) next = 0;
    else if (/^[0-9]$/.test(event.key)) next = Number(event.key);
    else return;
    event.preventDefault();
    this.#commit(next);
  };
}

function toInt(raw: string | null | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isNaN(n) ? fallback : n;
}

// CustomStateSet (`:state(disabled)` di CSS). Dilewati di lingkungan yang belum punya.
function toggleState(internals: ElementInternals, state: string, on: boolean): void {
  const states = (internals as { states?: Set<string> }).states;
  if (!states) return;
  if (on) states.add(state);
  else states.delete(state);
}

/** Daftarkan `<fet-rating>` (atau nama lain). Aman dipanggil berkali-kali. */
export function defineFetRating(tagName = "fet-rating"): void {
  if (typeof customElements === "undefined" || customElements.get(tagName)) return;
  customElements.define(tagName, class extends FetRating {});
}

declare global {
  interface HTMLElementTagNameMap {
    "fet-rating": FetRating;
  }
}
