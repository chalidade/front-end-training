import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Combobox, ComboboxInput, ComboboxLabel, ComboboxListbox, ComboboxOption } from "./index";

afterEach(cleanup);

const CITIES = [
  { id: "jkt", name: "Jakarta" },
  { id: "bdg", name: "Bandung" },
  { id: "bks", name: "Bekasi", disabled: true },
  { id: "bgr", name: "Bogor" },
];

function Example({ onValueChange = () => {}, onSubmit = () => {} }: { onValueChange?: (v: string | null) => void; onSubmit?: () => void }) {
  const [text, setText] = useState("");
  const shown = CITIES.filter((c) => c.name.toLowerCase().includes(text.toLowerCase()));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <Combobox inputValue={text} onInputValueChange={setText} onValueChange={onValueChange}>
        <ComboboxLabel>Kota</ComboboxLabel>
        <ComboboxInput />
        <ComboboxListbox>
          {shown.map((c) => (
            <ComboboxOption key={c.id} value={c.id} disabled={c.disabled ?? false}>
              {c.name}
            </ComboboxOption>
          ))}
        </ComboboxListbox>
      </Combobox>
    </form>
  );
}

const input = () => screen.getByRole("combobox");
const key = (k: string, opts: { altKey?: boolean } = {}) => fireEvent.keyDown(input(), { key: k, ...opts });
const active = () => {
  const id = input().getAttribute("aria-activedescendant");
  return id ? document.getElementById(id)?.textContent : null;
};

describe("Combobox: struktur ARIA", () => {
  it("menghubungkan label, input, dan listbox", () => {
    render(<Example />);
    const box = screen.getByRole("combobox", { name: "Kota" });
    expect(box.getAttribute("aria-autocomplete")).toBe("list");
    expect(box.getAttribute("aria-expanded")).toBe("false");
    const listbox = document.getElementById(box.getAttribute("aria-controls")!)!;
    expect(listbox.getAttribute("role")).toBe("listbox");
    expect(listbox.hidden).toBe(true);
    expect(listbox.getAttribute("aria-labelledby")).toBe(screen.getByText("Kota").id);
  });

  it("komponen di luar <Combobox> memberi pesan jelas", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<ComboboxInput />)).toThrow("<ComboboxInput> harus berada di dalam <Combobox>");
    vi.restoreAllMocks();
  });
});

describe("Combobox: keyboard", () => {
  it("↓ membuka dan mengaktifkan opsi pertama, panah berputar dan melewati disabled", () => {
    render(<Example />);
    key("ArrowDown");
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(active()).toBe("Jakarta");
    key("ArrowDown");
    key("ArrowDown");
    expect(active()).toBe("Bogor"); // Bekasi dilewati
    key("ArrowDown");
    expect(active()).toBe("Jakarta"); // berputar
    key("ArrowUp");
    expect(active()).toBe("Bogor");
  });

  it("↑ saat tertutup membuka di opsi terakhir; Alt+↓ hanya membuka", () => {
    render(<Example />);
    key("ArrowUp");
    expect(active()).toBe("Bogor");
    key("Escape");
    key("ArrowDown", { altKey: true });
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(active()).toBeNull();
  });

  it("Enter memilih opsi aktif tanpa mengirim form", () => {
    const onValueChange = vi.fn();
    const onSubmit = vi.fn();
    render(<Example onValueChange={onValueChange} onSubmit={onSubmit} />);
    key("ArrowDown");
    key("ArrowDown");
    key("Enter");
    expect(onValueChange).toHaveBeenCalledWith("bdg");
    expect(input()).toHaveProperty("value", "Bandung");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("option", { name: "Bandung", hidden: true }).getAttribute("aria-selected")).toBe("true");
    // Enter lagi tanpa opsi aktif: perilaku normal input (form terkirim).
    fireEvent.submit((input() as HTMLInputElement).form!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("Escape menutup dulu, lalu Escape kedua mengosongkan", () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    key("ArrowDown");
    key("Enter");
    fireEvent.change(input(), { target: { value: "Bo" } });
    expect(input().getAttribute("aria-expanded")).toBe("true");
    key("Escape");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(input()).toHaveProperty("value", "Jakarta"); // teks dikembalikan ke pilihan
    key("Escape");
    expect(input()).toHaveProperty("value", "");
    expect(onValueChange).toHaveBeenLastCalledWith(null);
  });
});

describe("Combobox: mengetik dan klik", () => {
  it("mengetik membuka daftar yang sudah difilter, tanpa opsi aktif", () => {
    render(<Example />);
    fireEvent.change(input(), { target: { value: "ba" } });
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Bandung"]);
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("klik opsi memilih; klik opsi disabled tidak", () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    fireEvent.click(input());
    fireEvent.click(screen.getByRole("option", { name: "Bekasi" }));
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: "Bogor" }));
    expect(onValueChange).toHaveBeenCalledWith("bgr");
    expect(input()).toHaveProperty("value", "Bogor");
  });

  it("blur menutup daftar dan mengembalikan teks yang tidak dipilih", () => {
    render(<Example />);
    fireEvent.change(input(), { target: { value: "xyz" } });
    fireEvent.blur(input());
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(input()).toHaveProperty("value", "");
  });

  it("mousedown pada opsi dicegah supaya fokus tetap di input", () => {
    render(<Example />);
    fireEvent.click(input());
    const notPrevented = fireEvent.mouseDown(screen.getByRole("option", { name: "Jakarta" }));
    expect(notPrevented).toBe(false);
  });
});

describe("Combobox: uncontrolled", () => {
  it("defaultValue dan defaultInputValue", () => {
    render(
      <Combobox defaultValue="bdg" defaultInputValue="Bandung">
        <ComboboxLabel>Kota</ComboboxLabel>
        <ComboboxInput />
        <ComboboxListbox>
          <ComboboxOption value="jkt">Jakarta</ComboboxOption>
          <ComboboxOption value="bdg" label="Kota Bandung">
            Bandung <small>Jawa Barat</small>
          </ComboboxOption>
        </ComboboxListbox>
      </Combobox>,
    );
    expect(input()).toHaveProperty("value", "Bandung");
    key("ArrowDown");
    key("ArrowDown");
    key("Enter");
    expect(input()).toHaveProperty("value", "Kota Bandung"); // dari prop label, bukan teks isi
  });
});
