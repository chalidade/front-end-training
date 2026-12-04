/**
 * `<fet-tabs>`: menambahkan perilaku Tabs (pola WAI-ARIA APG) ke HTML biasa.
 *
 * Ini "HTML web component": tidak ada shadow DOM dan tidak ada template. Markup-nya milikmu dan
 * sudah berguna sebelum JavaScript jalan (semua panel terlihat, tombol bisa dibaca). Setelah
 * elemen di-upgrade, ia menambahkan role, id, aria-*, roving tabindex, dan navigasi keyboard.
 *
 * ```html
 * <fet-tabs value="akun">
 *   <div role="tablist" aria-label="Pengaturan">
 *     <button data-tab="akun">Akun</button>
 *     <button data-tab="billing">Billing</button>
 *   </div>
 *   <section data-panel="akun">…</section>
 *   <section data-panel="billing">…</section>
 * </fet-tabs>
 * ```
 */

let counter = 0;

export interface FetTabsChangeDetail {
  value: string;
}

// Di lingkungan tanpa DOM (SSR, Node), modul tetap bisa diimpor tanpa error.
const Base = (typeof HTMLElement === "undefined" ? class {} : HTMLElement) as typeof HTMLElement;

export class FetTabs extends Base {
  static observedAttributes = ["value", "orientation"];

  #id = `fet-tabs-${++counter}`;
  #observer: MutationObserver | undefined;

  /** Tab aktif. Mengubahnya tidak memicu event `change`, sama seperti `input.value`. */
  get value(): string {
    return this.getAttribute("value") ?? "";
  }
  set value(next: string) {
    this.setAttribute("value", next);
  }

  get orientation(): "horizontal" | "vertical" {
    return this.getAttribute("orientation") === "vertical" ? "vertical" : "horizontal";
  }

  /** `automatic` (default): panah langsung memilih. `manual`: Enter/Spasi yang memilih. */
  get activation(): "automatic" | "manual" {
    return this.getAttribute("activation") === "manual" ? "manual" : "automatic";
  }

  get #tablist(): HTMLElement | null {
    return this.querySelector<HTMLElement>('[role="tablist"]');
  }
  get #tabs(): HTMLElement[] {
    return Array.from(this.#tablist?.querySelectorAll<HTMLElement>("[data-tab]") ?? []);
  }
  get #panels(): HTMLElement[] {
    return Array.from(this.querySelectorAll<HTMLElement>("[data-panel]")).filter(
      (panel) => panel.closest("fet-tabs, [data-fet-tabs]") === this,
    );
  }

  connectedCallback(): void {
    this.setAttribute("data-fet-tabs", "");
    this.addEventListener("click", this.#onClick);
    this.addEventListener("keydown", this.#onKeyDown);
    // Tab atau panel yang ditambah belakangan (misalnya dari fetch) ikut diatur.
    this.#observer = new MutationObserver(() => this.#sync());
    this.#observer.observe(this, { childList: true, subtree: true });
    this.#sync();
  }

  disconnectedCallback(): void {
    this.removeEventListener("click", this.#onClick);
    this.removeEventListener("keydown", this.#onKeyDown);
    this.#observer?.disconnect();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.#sync();
  }

  #sync(): void {
    // MutationObserver hanya mengamati childList, jadi atribut yang ditulis di sini tidak
    // memicu #sync lagi. setAttr juga melewati atribut yang nilainya sudah sama.
    const tabs = this.#tabs;
    const enabled = tabs.filter((tab) => !isDisabled(tab));
    const values = tabs.map((tab) => tab.dataset.tab ?? "");
    // Kalau value kosong atau tidak ada, pakai tab pertama yang tidak disabled.
    const value = values.includes(this.value) ? this.value : (enabled[0]?.dataset.tab ?? "");
    if (value && value !== this.value) setAttr(this, "value", value);

    const tablist = this.#tablist;
    if (tablist) {
      tablist.setAttribute("aria-orientation", this.orientation);
    }
    for (const tab of tabs) {
      const key = tab.dataset.tab ?? "";
      const selected = key === value;
      setAttr(tab, "role", "tab");
      setAttr(tab, "id", `${this.#id}-tab-${slug(key)}`);
      setAttr(tab, "aria-controls", `${this.#id}-panel-${slug(key)}`);
      setAttr(tab, "aria-selected", String(selected));
      setAttr(tab, "tabindex", selected ? "0" : "-1");
      setAttr(tab, "data-state", selected ? "active" : "inactive");
      if (tab instanceof HTMLButtonElement && !tab.hasAttribute("type")) tab.type = "button";
    }
    for (const panel of this.#panels) {
      const key = panel.dataset.panel ?? "";
      const selected = key === value;
      setAttr(panel, "role", "tabpanel");
      setAttr(panel, "id", `${this.#id}-panel-${slug(key)}`);
      setAttr(panel, "aria-labelledby", `${this.#id}-tab-${slug(key)}`);
      setAttr(panel, "tabindex", "0");
      setAttr(panel, "data-state", selected ? "active" : "inactive");
      panel.hidden = !selected;
    }
  }

  #select(value: string): void {
    if (value === this.value) return;
    this.value = value;
    this.dispatchEvent(
      new CustomEvent<FetTabsChangeDetail>("change", { detail: { value }, bubbles: true }),
    );
  }

  #onClick = (event: Event): void => {
    const tab = (event.target as Element | null)?.closest<HTMLElement>("[data-tab]");
    if (!tab || !this.#tabs.includes(tab) || isDisabled(tab)) return;
    this.#select(tab.dataset.tab ?? "");
  };

  #onKeyDown = (event: KeyboardEvent): void => {
    const tabs = this.#tabs.filter((tab) => !isDisabled(tab));
    const current = tabs.indexOf(event.target as HTMLElement);
    if (current === -1) return;

    const vertical = this.orientation === "vertical";
    let next: number;
    if (event.key === (vertical ? "ArrowDown" : "ArrowRight")) next = (current + 1) % tabs.length;
    else if (event.key === (vertical ? "ArrowUp" : "ArrowLeft")) next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;

    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    target.focus();
    if (this.activation === "automatic") this.#select(target.dataset.tab ?? "");
  };
}

function isDisabled(el: HTMLElement): boolean {
  return el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
}

function slug(value: string): string {
  return value.replace(/[^\w-]/g, "_");
}

// Hanya menulis atribut kalau nilainya berubah, supaya tidak memicu MutationObserver
// atau style recalculation tanpa perlu.
function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/**
 * Daftarkan `<fet-tabs>` (atau nama lain). Aman dipanggil berkali-kali. Paket ini tidak
 * mendaftarkan apa pun saat diimpor, supaya bebas side effect dan tree-shakeable.
 */
export function defineFetTabs(tagName = "fet-tabs"): void {
  if (typeof customElements === "undefined" || customElements.get(tagName)) return;
  customElements.define(tagName, class extends FetTabs {});
}

declare global {
  interface HTMLElementTagNameMap {
    "fet-tabs": FetTabs;
  }
}
