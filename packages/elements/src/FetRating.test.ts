import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { defineFetRating, type FetRating } from "./index";

// jsdom punya ElementInternals untuk ARIA, tapi belum untuk form (setFormValue, setValidity).
// Stub minimal ini mencatat apa yang dikirim komponen; perilaku form sungguhan diuji di Chromium
// (lihat docs toolkit/elements).
interface FakeInternals {
  formValue: string | null;
  validity: { valueMissing?: boolean };
  message: string;
}
const fake = (el: Element) => (el as unknown as { __fake: FakeInternals }).__fake;

beforeAll(() => {
  const proto = ElementInternals.prototype as unknown as Record<string, unknown>;
  proto.setFormValue = function (this: { __host?: Element }, value: string | null) {
    state(this).formValue = value;
  };
  proto.setValidity = function (flags: { valueMissing?: boolean }, message = "") {
    state(this).validity = flags;
    state(this).message = message;
  };
  const attach = HTMLElement.prototype.attachInternals;
  HTMLElement.prototype.attachInternals = function () {
    const internals = attach.call(this);
    const record: FakeInternals = { formValue: null, validity: {}, message: "" };
    (internals as unknown as { __fake: FakeInternals }).__fake = record;
    (this as unknown as { __fake: FakeInternals }).__fake = record;
    return internals;
  };
  function state(internals: unknown): FakeInternals {
    return (internals as { __fake: FakeInternals }).__fake;
  }
  defineFetRating();
});
afterEach(() => {
  document.body.innerHTML = "";
});

function mount(attrs = "", inner = "") {
  document.body.innerHTML = `<fet-rating ${attrs}>${inner}</fet-rating>`;
  return document.querySelector("fet-rating") as FetRating;
}
const internalsOf = (el: FetRating) => fake(el);
const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
const star = (el: FetRating, n: number) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-value="${n}"]`)!;

describe("<fet-rating>: render dan nilai", () => {
  it("merender `max` bintang dan mengisi sesuai atribut value", () => {
    const el = mount('name="nilai" value="3" max="4"');
    expect(el.value).toBe(3);
    expect(el.shadowRoot!.querySelectorAll('[part~="star"]')).toHaveLength(4);
    expect(el.shadowRoot!.querySelectorAll('[part~="filled"]')).toHaveLength(3);
    expect(el.getAttribute("tabindex")).toBe("0");
    expect(internalsOf(el).formValue).toBe("3");
  });

  it("nilai 0 tidak ikut form, dan nilai di luar rentang dipotong", () => {
    const el = mount('value="9"');
    expect(el.value).toBe(5);
    el.value = 0;
    expect(internalsOf(el).formValue).toBeNull();
    el.value = -2;
    expect(el.value).toBe(0);
  });

  it("mengecilkan max ikut memotong nilai", () => {
    const el = mount('value="5"');
    el.max = 3;
    expect(el.value).toBe(3);
    expect(el.shadowRoot!.querySelectorAll('[part~="star"]')).toHaveLength(3);
  });
});

describe("<fet-rating>: semantik", () => {
  it("role slider dengan aria-value*, tanpa menimpa atribut milik pemakai", () => {
    // jsdom belum mendukung ARIA di ElementInternals, jadi di sini jalur fallback ke atribut.
    const el = mount('value="3" max="4" aria-valuetext="tiga bintang"');
    expect(el.getAttribute("role")).toBe("slider");
    expect(el.getAttribute("aria-valuenow")).toBe("3");
    expect(el.getAttribute("aria-valuemax")).toBe("4");
    expect(el.getAttribute("aria-valuetext")).toBe("tiga bintang");
    el.value = 1;
    expect(el.getAttribute("aria-valuenow")).toBe("1");
    expect(el.getAttribute("aria-valuetext")).toBe("tiga bintang");
  });
});

describe("<fet-rating>: interaksi", () => {
  it("klik bintang memilih nilai dan memicu input lalu change", () => {
    const el = mount();
    const events: string[] = [];
    el.addEventListener("input", () => events.push("input"));
    el.addEventListener("change", (e) => events.push(`change:${(e as CustomEvent).detail.value}`));
    star(el, 4).click();
    expect(el.value).toBe(4);
    expect(events).toEqual(["input", "change:4"]);
  });

  it("klik bintang yang sama mengosongkan, kecuali required", () => {
    const el = mount('value="2"');
    star(el, 2).click();
    expect(el.value).toBe(0);
    el.required = true;
    star(el, 2).click();
    star(el, 2).click();
    expect(el.value).toBe(2);
  });

  it("keyboard: panah, Home/End, angka, dan Backspace", () => {
    const el = mount('value="2"');
    key(el, "ArrowRight");
    expect(el.value).toBe(3);
    key(el, "ArrowDown");
    expect(el.value).toBe(2);
    key(el, "End");
    expect(el.value).toBe(5);
    key(el, "ArrowRight"); // sudah di max, tetap 5
    expect(el.value).toBe(5);
    key(el, "Home");
    expect(el.value).toBe(1);
    key(el, "ArrowLeft"); // panah tidak mengosongkan
    expect(el.value).toBe(1);
    key(el, "4");
    expect(el.value).toBe(4);
    key(el, "Backspace");
    expect(el.value).toBe(0);
  });

  it("mengubah value dari kode tidak memicu event, sama seperti input.value", () => {
    const el = mount();
    const onChange = vi.fn();
    el.addEventListener("change", onChange);
    el.value = 3;
    expect(onChange).not.toHaveBeenCalled();
  });

  it("disabled dan readonly menolak interaksi", () => {
    const el = mount('value="2" disabled');
    star(el, 5).click();
    key(el, "End");
    expect(el.value).toBe(2);
    expect(el.hasAttribute("tabindex")).toBe(false);
    el.disabled = false;
    el.readOnly = true;
    star(el, 5).click();
    expect(el.value).toBe(2);
    expect(el.getAttribute("tabindex")).toBe("0");
  });
});

describe("<fet-rating>: form", () => {
  it("required yang kosong menandai valueMissing dengan pesan bisa diganti", () => {
    const el = mount('required required-message="Beri nilai dulu."');
    expect(internalsOf(el).validity).toEqual({ valueMissing: true });
    expect(internalsOf(el).message).toBe("Beri nilai dulu.");
    star(el, 3).click();
    expect(internalsOf(el).validity).toEqual({});
  });

  it("formResetCallback kembali ke atribut value, bukan nilai terakhir", () => {
    const el = mount('value="2"');
    star(el, 5).click();
    el.setAttribute("value", "1"); // sudah "dirty": atribut tidak menimpa nilai pengguna
    expect(el.value).toBe(5);
    el.formResetCallback();
    expect(el.value).toBe(1);
  });

  it("formDisabledCallback (fieldset disabled) memperlakukan elemen sebagai disabled", () => {
    const el = mount('value="2"');
    el.formDisabledCallback(true);
    key(el, "End");
    expect(el.value).toBe(2);
    el.formDisabledCallback(false);
    key(el, "End");
    expect(el.value).toBe(5);
  });

  it("konten fallback dimatikan supaya tidak ikut terkirim", () => {
    const el = mount('name="nilai"', '<select name="nilai"><option>3</option></select>');
    expect(el.querySelector("select")!.disabled).toBe(true);
  });
});

describe("defineFetRating", () => {
  it("aman dipanggil lagi dan bisa memakai nama lain", () => {
    expect(() => defineFetRating()).not.toThrow();
    defineFetRating("app-rating");
    expect(customElements.get("app-rating")).toBeDefined();
  });
});
