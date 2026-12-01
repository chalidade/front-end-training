import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { defineFetTabs, type FetTabs } from "./index";

beforeAll(() => defineFetTabs());
afterEach(() => {
  document.body.innerHTML = "";
});

function mount(attrs = "", extra = "") {
  document.body.innerHTML = `
    <button id="before">sebelum</button>
    <fet-tabs ${attrs}>
      <div role="tablist" aria-label="Pengaturan">
        <button data-tab="akun">Akun</button>
        <button data-tab="billing" ${extra}>Billing</button>
        <button data-tab="catatan">Catatan</button>
      </div>
      <section data-panel="akun"><input aria-label="Nama"></section>
      <section data-panel="billing">Isi billing</section>
      <section data-panel="catatan">Isi catatan</section>
    </fet-tabs>`;
  return document.querySelector("fet-tabs") as FetTabs;
}
const tab = (v: string) => document.querySelector<HTMLButtonElement>(`[data-tab="${v}"]`)!;
const panel = (v: string) => document.querySelector<HTMLElement>(`[data-panel="${v}"]`)!;
const key = (k: string) =>
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

describe("<fet-tabs>: upgrade", () => {
  it("menambahkan role, id, dan aria ke markup biasa", () => {
    const el = mount();
    expect(el.value).toBe("akun"); // default ke tab pertama
    expect(tab("akun").getAttribute("role")).toBe("tab");
    expect(tab("akun").getAttribute("aria-selected")).toBe("true");
    expect(tab("akun").getAttribute("aria-controls")).toBe(panel("akun").id);
    expect(panel("akun").getAttribute("role")).toBe("tabpanel");
    expect(panel("akun").getAttribute("aria-labelledby")).toBe(tab("akun").id);
    expect(tab("akun").type).toBe("button");
    expect(el.querySelector('[role="tablist"]')!.getAttribute("aria-orientation")).toBe("horizontal");
  });

  it("roving tabindex dan panel tersembunyi", () => {
    mount('value="billing"');
    expect([tab("akun").tabIndex, tab("billing").tabIndex, tab("catatan").tabIndex]).toEqual([-1, 0, -1]);
    expect([panel("akun").hidden, panel("billing").hidden, panel("catatan").hidden]).toEqual([true, false, true]);
  });

  it("id unik untuk setiap instance", () => {
    document.body.innerHTML = `
      <fet-tabs><div role="tablist"><button data-tab="a">A</button></div><div data-panel="a"></div></fet-tabs>
      <fet-tabs><div role="tablist"><button data-tab="a">A</button></div><div data-panel="a"></div></fet-tabs>`;
    const ids = Array.from(document.querySelectorAll('[role="tab"]')).map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("<fet-tabs>: interaksi", () => {
  it("klik memilih tab dan memicu event change", () => {
    const el = mount();
    const onChange = vi.fn();
    el.addEventListener("change", (e) => onChange((e as CustomEvent).detail));
    tab("catatan").click();
    expect(el.value).toBe("catatan");
    expect(panel("catatan").hidden).toBe(false);
    expect(onChange).toHaveBeenCalledWith({ value: "catatan" });
  });

  it("mengubah value lewat properti tidak memicu change", () => {
    const el = mount();
    const onChange = vi.fn();
    el.addEventListener("change", onChange);
    el.value = "billing";
    expect(tab("billing").getAttribute("aria-selected")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("panah dengan wrap, Home/End, dan melewati disabled", () => {
    mount("", "disabled");
    tab("akun").focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("catatan"));
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("akun"));
    key("End");
    expect(document.activeElement).toBe(tab("catatan"));
    key("Home");
    expect(document.activeElement).toBe(tab("akun"));
  });

  it("activation=manual: panah hanya memindah fokus", () => {
    const el = mount('activation="manual"');
    tab("akun").focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("billing"));
    expect(el.value).toBe("akun");
    tab("billing").click();
    expect(el.value).toBe("billing");
  });

  it("orientation=vertical memakai atas/bawah", () => {
    const el = mount('orientation="vertical"');
    expect(el.querySelector('[role="tablist"]')!.getAttribute("aria-orientation")).toBe("vertical");
    tab("akun").focus();
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("akun"));
    key("ArrowDown");
    expect(document.activeElement).toBe(tab("billing"));
  });

  it("tab yang ditambah belakangan ikut diatur", async () => {
    const el = mount();
    const btn = document.createElement("button");
    btn.dataset.tab = "baru";
    btn.textContent = "Baru";
    el.querySelector('[role="tablist"]')!.append(btn);
    const p = document.createElement("section");
    p.dataset.panel = "baru";
    el.append(p);
    await Promise.resolve(); // MutationObserver berjalan sebagai microtask
    expect(btn.getAttribute("role")).toBe("tab");
    expect(p.hidden).toBe(true);
    btn.click();
    expect(p.hidden).toBe(false);
  });

  it("defineFetTabs aman dipanggil berkali-kali dan menerima nama lain", () => {
    expect(() => defineFetTabs()).not.toThrow();
    defineFetTabs("app-tabs");
    expect(customElements.get("app-tabs")).toBeDefined();
  });
});
