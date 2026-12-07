import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Menu, MenuButton, MenuItem, MenuList } from "./index";

afterEach(cleanup);

function Example({ onRename = () => {}, onDelete = () => {}, keepOpen = false }: { onRename?: () => void; onDelete?: () => void; keepOpen?: boolean }) {
  return (
    <>
      <Menu>
        <MenuButton>Aksi</MenuButton>
        <MenuList>
          <MenuItem
            onSelect={(e) => {
              if (keepOpen) e.preventDefault();
              onRename();
            }}
          >
            Ubah nama
          </MenuItem>
          <MenuItem disabled>Arsipkan</MenuItem>
          <MenuItem>Duplikat</MenuItem>
          <MenuItem onSelect={onDelete}>Hapus</MenuItem>
        </MenuList>
      </Menu>
      <button>Sesudah</button>
    </>
  );
}

const button = () => screen.getByRole("button", { name: "Aksi" });
const menu = () => screen.getByRole("menu", { hidden: true });
const focused = () => document.activeElement?.textContent;
const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });

describe("Menu: struktur ARIA", () => {
  it("tombol menunjuk menu, menu diberi nama oleh tombol", () => {
    render(<Example />);
    expect(button().getAttribute("aria-haspopup")).toBe("menu");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().getAttribute("aria-controls")).toBe(menu().id);
    expect(menu().getAttribute("aria-labelledby")).toBe(button().id);
    expect(menu().hidden).toBe(true);
    expect(screen.getAllByRole("menuitem", { hidden: true }).map((i) => i.tabIndex)).toEqual([-1, -1, -1, -1]);
  });

  it("komponen di luar <Menu> memberi pesan jelas", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<MenuItem>x</MenuItem>)).toThrow("<MenuItem> harus berada di dalam <Menu>");
    vi.restoreAllMocks();
  });
});

describe("Menu: membuka", () => {
  it("klik membuka dan memfokus item pertama, klik lagi menutup", () => {
    render(<Example />);
    fireEvent.click(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(menu().hidden).toBe(false);
    expect(focused()).toBe("Ubah nama");
    fireEvent.click(button());
    expect(menu().hidden).toBe(true);
  });

  it("↓ di tombol membuka ke item pertama, ↑ ke item terakhir", () => {
    render(<Example />);
    button().focus();
    key("ArrowUp");
    expect(focused()).toBe("Hapus");
    key("Escape");
    expect(document.activeElement).toBe(button());
    key("ArrowDown");
    expect(focused()).toBe("Ubah nama");
  });
});

describe("Menu: keyboard di dalam menu", () => {
  it("panah berputar, Home/End, dan item disabled tetap bisa difokus", () => {
    render(<Example />);
    fireEvent.click(button());
    key("ArrowDown");
    expect(focused()).toBe("Arsipkan");
    key("End");
    expect(focused()).toBe("Hapus");
    key("ArrowDown");
    expect(focused()).toBe("Ubah nama");
    key("ArrowUp");
    expect(focused()).toBe("Hapus");
    key("Home");
    expect(focused()).toBe("Ubah nama");
  });

  it("type-ahead memindah ke item berikutnya yang diawali huruf itu", () => {
    render(<Example />);
    fireEvent.click(button());
    key("d");
    expect(focused()).toBe("Duplikat");
    key("h");
    expect(focused()).toBe("Hapus");
    key("u");
    expect(focused()).toBe("Ubah nama");
  });

  it("Enter memilih, menutup, dan mengembalikan fokus ke tombol", () => {
    const onDelete = vi.fn();
    render(<Example onDelete={onDelete} />);
    fireEvent.click(button());
    key("End");
    key("Enter");
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).toBe(button());
  });

  it("Spasi memilih saat keyup, seperti <button> native", () => {
    const onRename = vi.fn();
    render(<Example onRename={onRename} />);
    fireEvent.click(button());
    key(" ");
    expect(onRename).not.toHaveBeenCalled();
    fireEvent.keyUp(document.activeElement!, { key: " " });
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it("item disabled tidak bisa dipilih", () => {
    render(<Example />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "Arsipkan" }));
    expect(menu().hidden).toBe(false);
  });

  it("preventDefault di onSelect membuat menu tetap terbuka", () => {
    const onRename = vi.fn();
    render(<Example onRename={onRename} keepOpen />);
    fireEvent.click(button());
    fireEvent.click(screen.getByRole("menuitem", { name: "Ubah nama" }));
    expect(onRename).toHaveBeenCalled();
    expect(menu().hidden).toBe(false);
  });

  it("Tab menutup tanpa menarik fokus kembali ke tombol", () => {
    render(<Example />);
    fireEvent.click(button());
    key("Tab");
    expect(menu().hidden).toBe(true);
    expect(document.activeElement).not.toBe(button());
  });

  it("klik di luar menutup", () => {
    render(<Example />);
    fireEvent.click(button());
    fireEvent.mouseDown(screen.getByRole("button", { name: "Sesudah" }));
    expect(menu().hidden).toBe(true);
  });
});
