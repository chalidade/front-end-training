import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tab, TabList, TabPanel, Tabs, type TabsProps } from "./index";

afterEach(cleanup);

function Example(props: Partial<TabsProps> & { disableB?: boolean }) {
  const { disableB = false, ...tabsProps } = props;
  return (
    <Tabs defaultValue="a" {...tabsProps}>
      <TabList aria-label="Pengaturan">
        <Tab value="a">Akun</Tab>
        <Tab value="b" disabled={disableB}>
          Billing
        </Tab>
        <Tab value="c">Catatan</Tab>
      </TabList>
      <TabPanel value="a">
        <input aria-label="Nama" />
      </TabPanel>
      <TabPanel value="b">Isi billing</TabPanel>
      <TabPanel value="c">Isi catatan</TabPanel>
    </Tabs>
  );
}

const tab = (name: string) => screen.getByRole("tab", { name });
const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });

describe("Tabs: struktur ARIA", () => {
  it("menghubungkan tab dan panel lewat id", () => {
    render(<Example />);
    const list = screen.getByRole("tablist", { name: "Pengaturan" });
    expect(list.getAttribute("aria-orientation")).toBe("horizontal");

    const akun = tab("Akun");
    const panel = screen.getByRole("tabpanel", { name: "Akun" });
    expect(akun.getAttribute("aria-selected")).toBe("true");
    expect(akun.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(akun.id);
    expect(tab("Billing").getAttribute("aria-selected")).toBe("false");
  });

  it("hanya panel aktif yang terlihat, dan hanya tab aktif yang ada di urutan Tab", () => {
    render(<Example />);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    expect(tab("Akun").tabIndex).toBe(0);
    expect(tab("Billing").tabIndex).toBe(-1);
    expect(tab("Catatan").tabIndex).toBe(-1);
  });

  it("melempar error yang jelas kalau dipakai di luar <Tabs>", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Tab value="x">X</Tab>)).toThrow("<Tab> harus berada di dalam <Tabs>");
    vi.restoreAllMocks();
  });
});

describe("Tabs: keyboard (automatic)", () => {
  it("panah kanan/kiri memindah fokus dan memilih, dengan wrap", () => {
    render(<Example />);
    act(() => tab("Akun").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("Billing"));
    expect(tab("Billing").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("Isi billing");

    key("ArrowRight");
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("Akun"));
    key("ArrowLeft");
    expect(document.activeElement).toBe(tab("Catatan"));
  });

  it("Home/End ke tab pertama/terakhir", () => {
    render(<Example />);
    act(() => tab("Akun").focus());
    key("End");
    expect(document.activeElement).toBe(tab("Catatan"));
    key("Home");
    expect(document.activeElement).toBe(tab("Akun"));
  });

  it("melewati tab disabled", () => {
    render(<Example disableB />);
    act(() => tab("Akun").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("Catatan"));
  });

  it("vertical memakai panah atas/bawah dan mengabaikan kiri/kanan", () => {
    render(<Example orientation="vertical" />);
    expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe("vertical");
    act(() => tab("Akun").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("Akun"));
    key("ArrowDown");
    expect(document.activeElement).toBe(tab("Billing"));
    key("ArrowUp");
    expect(document.activeElement).toBe(tab("Akun"));
  });
});

describe("Tabs: manual activation dan controlled", () => {
  it("manual: panah hanya memindah fokus, klik/Enter yang memilih", () => {
    render(<Example activation="manual" />);
    act(() => tab("Akun").focus());
    key("ArrowRight");
    expect(document.activeElement).toBe(tab("Billing"));
    expect(tab("Billing").getAttribute("aria-selected")).toBe("false");
    // Tab adalah <button>, jadi Enter/Spasi di browser memicu click.
    fireEvent.click(tab("Billing"));
    expect(tab("Billing").getAttribute("aria-selected")).toBe("true");
  });

  it("controlled: mengikuti value dan melapor lewat onValueChange", () => {
    const onValueChange = vi.fn();
    function Controlled() {
      const [value, setValue] = useState("a");
      return (
        <Example
          value={value}
          onValueChange={(v) => {
            onValueChange(v);
            if (v !== "c") setValue(v); // menolak tab c
          }}
        />
      );
    }
    render(<Controlled />);
    fireEvent.click(tab("Billing"));
    expect(tab("Billing").getAttribute("aria-selected")).toBe("true");
    fireEvent.click(tab("Catatan"));
    expect(onValueChange).toHaveBeenLastCalledWith("c");
    expect(tab("Catatan").getAttribute("aria-selected")).toBe("false");
  });

  it("panel tetap ter-mount saat disembunyikan, jadi isian tidak hilang", () => {
    render(<Example />);
    const input = screen.getByRole("textbox", { name: "Nama" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Budi" } });
    fireEvent.click(tab("Billing"));
    fireEvent.click(tab("Akun"));
    expect((screen.getByRole("textbox", { name: "Nama" }) as HTMLInputElement).value).toBe("Budi");
  });
});
