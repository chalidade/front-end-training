import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Dialog, DialogClose, DialogDescription, DialogTitle } from "./index";

// jsdom belum mengimplementasikan showModal()/close(). Stub minimal ini hanya mengatur atribut
// `open` dan event `close`; perilaku browser sungguhan (inert, top layer, fokus) diuji di
// Chromium, lihat docs/toolkit/ui.md.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
    const first = this.querySelector<HTMLElement>("button, input, [tabindex]");
    first?.focus();
  };
  HTMLDialogElement.prototype.close = function () {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(cleanup);

function Example({ onOpenChange = () => {}, closeOnBackdropClick }: { onOpenChange?: (o: boolean) => void; closeOnBackdropClick?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Hapus proyek</button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          onOpenChange(o);
          setOpen(o);
        }}
        {...(closeOnBackdropClick === undefined ? {} : { closeOnBackdropClick })}
      >
        <DialogTitle>Hapus proyek?</DialogTitle>
        <DialogDescription>Tindakan ini tidak bisa dibatalkan.</DialogDescription>
        <DialogClose>Batal</DialogClose>
      </Dialog>
    </>
  );
}

const dialogEl = () => document.querySelector("dialog") as HTMLDialogElement;

describe("Dialog", () => {
  it("tertutup: tidak merender isi dan tidak memanggil showModal", () => {
    render(<Example />);
    expect(dialogEl().open).toBe(false);
    expect(screen.queryByText("Hapus proyek?")).toBeNull();
  });

  it("terbuka: showModal, nama dan deskripsi aksesibel, fokus masuk", () => {
    render(<Example />);
    fireEvent.click(screen.getByText("Hapus proyek"));
    const dialog = dialogEl();
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute("data-state")).toBe("open");
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe("Hapus proyek?");
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Tindakan ini tidak bisa dibatalkan.",
    );
    expect(document.activeElement).toBe(screen.getByText("Batal"));
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("DialogClose menutup, mengembalikan fokus ke pemicu, dan membuka kunci scroll", () => {
    const onOpenChange = vi.fn();
    render(<Example onOpenChange={onOpenChange} />);
    const trigger = screen.getByText("Hapus proyek");
    act(() => trigger.focus());
    fireEvent.click(trigger);
    fireEvent.click(screen.getByText("Batal"));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(dialogEl().open).toBe(false);
    expect(document.activeElement).toBe(trigger);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("Escape (event cancel) dicegah lalu diteruskan ke onOpenChange", () => {
    render(<Example />);
    fireEvent.click(screen.getByText("Hapus proyek"));
    const cancel = new Event("cancel", { cancelable: true });
    act(() => {
      dialogEl().dispatchEvent(cancel);
    });
    expect(cancel.defaultPrevented).toBe(true);
    expect(dialogEl().open).toBe(false);
  });

  it("klik backdrop menutup, klik di dalam kotak tidak", () => {
    render(<Example />);
    fireEvent.click(screen.getByText("Hapus proyek"));
    const dialog = dialogEl();
    dialog.getBoundingClientRect = () => ({ left: 100, right: 300, top: 100, bottom: 200 }) as DOMRect;
    fireEvent.click(dialog, { clientX: 150, clientY: 150 }); // padding dialog, masih di dalam
    expect(dialog.open).toBe(true);
    fireEvent.click(screen.getByText("Hapus proyek?"), { clientX: 10, clientY: 10 }); // target bukan dialog
    expect(dialog.open).toBe(true);
    fireEvent.click(dialog, { clientX: 10, clientY: 10 }); // backdrop
    expect(dialog.open).toBe(false);
  });

  it("closeOnBackdropClick={false} mengabaikan klik backdrop", () => {
    render(<Example closeOnBackdropClick={false} />);
    fireEvent.click(screen.getByText("Hapus proyek"));
    dialogEl().getBoundingClientRect = () => ({ left: 100, right: 300, top: 100, bottom: 200 }) as DOMRect;
    fireEvent.click(dialogEl(), { clientX: 10, clientY: 10 });
    expect(dialogEl().open).toBe(true);
  });

  it("melempar error yang jelas kalau DialogTitle dipakai di luar <Dialog>", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<DialogTitle>X</DialogTitle>)).toThrow("<DialogTitle> harus berada di dalam <Dialog>");
    vi.restoreAllMocks();
  });
});
