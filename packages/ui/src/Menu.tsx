import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";

/**
 * Menu mengikuti pola WAI-ARIA APG "Menu Button":
 * https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/
 *
 * Berbeda dengan Combobox, fokus DOM benar-benar pindah ke item menu (roving focus). Menu
 * adalah daftar *aksi*, bukan navigasi: untuk daftar tautan, pakai `<nav>` dan `<a>` biasa.
 */

type FocusTarget = "first" | "last" | null;

interface MenuContextValue {
  baseId: string;
  open: boolean;
  openMenu: (focus: FocusTarget) => void;
  closeMenu: (returnFocus: boolean) => void;
  buttonRef: MutableRefObject<HTMLButtonElement | null>;
  menuRef: MutableRefObject<HTMLElement | null>;
}

const MenuContext = createContext<MenuContextValue | null>(null);

function useMenuContext(component: string): MenuContextValue {
  const ctx = useContext(MenuContext);
  if (!ctx) throw new Error(`<${component}> harus berada di dalam <Menu>`);
  return ctx;
}

/** Item menu sesuai urutan DOM, termasuk yang disabled (APG: tetap bisa difokus). */
function menuItems(menu: HTMLElement | null): HTMLElement[] {
  return Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
}

function focusItem(menu: HTMLElement | null, focus: FocusTarget): void {
  const items = menuItems(menu);
  const target = focus === "last" ? items[items.length - 1] : items[0];
  (target ?? menu)?.focus();
}

export interface MenuProps {
  /** Terbuka atau tidak (controlled). Biasanya tidak perlu: Menu mengatur dirinya sendiri. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

export function Menu({ open: controlled, defaultOpen = false, onOpenChange, children }: MenuProps) {
  const baseId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultOpen);
  // Item yang difokus begitu menu tampil. Ref, bukan state: tidak ada yang perlu dirender ulang.
  const pendingFocus = useRef<FocusTarget>(null);
  const open = controlled ?? uncontrolled;

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlled === undefined) setUncontrolled(next);
      onOpenChange?.(next);
    },
    [controlled, onOpenChange],
  );

  const openMenu = useCallback(
    (focus: FocusTarget) => {
      if (open) {
        focusItem(menuRef.current, focus);
        return;
      }
      pendingFocus.current = focus ?? "first";
      setOpen(true);
    },
    [open, setOpen],
  );

  const closeMenu = useCallback(
    (returnFocus: boolean) => {
      if (open) setOpen(false);
      if (returnFocus) buttonRef.current?.focus();
    },
    [open, setOpen],
  );

  // Fokus dipindah setelah menu tampil (hidden dilepas), bukan saat tombol ditekan.
  useEffect(() => {
    if (!open || pendingFocus.current === null) return;
    focusItem(menuRef.current, pendingFocus.current);
    pendingFocus.current = null;
  }, [open]);

  // Klik di luar tombol dan menu menutup menu, tanpa merebut fokus.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open, setOpen]);

  return (
    <MenuContext.Provider value={{ baseId, open, openMenu, closeMenu, buttonRef, menuRef }}>
      {children}
    </MenuContext.Provider>
  );
}

export type MenuButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function MenuButton({ onClick, onKeyDown, ...rest }: MenuButtonProps) {
  const { baseId, open, openMenu, closeMenu, buttonRef } = useMenuContext("MenuButton");
  return (
    <button
      ref={buttonRef}
      type="button"
      id={`${baseId}-button`}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={`${baseId}-menu`}
      data-state={open ? "open" : "closed"}
      {...rest}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        if (open) closeMenu(false);
        else openMenu("first");
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        // Enter dan Spasi sudah memicu click pada <button>; di sini cukup panah.
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          openMenu(event.key === "ArrowUp" ? "last" : "first");
        }
      }}
    />
  );
}

export type MenuListProps = HTMLAttributes<HTMLElement>;

export function MenuList({ onKeyDown, ...rest }: MenuListProps) {
  const { baseId, open, closeMenu, menuRef } = useMenuContext("MenuList");

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const items = menuItems(menuRef.current);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (index: number) => items[(index + items.length) % items.length]?.focus();

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(current + 1);
        return;
      case "ArrowUp":
        event.preventDefault();
        focusAt(current === -1 ? -1 : current - 1);
        return;
      case "Home":
        event.preventDefault();
        focusAt(0);
        return;
      case "End":
        event.preventDefault();
        focusAt(-1);
        return;
      case "Escape":
        event.preventDefault();
        closeMenu(true);
        return;
      case "Tab":
        // Tab tidak berpindah antar-item: menu ditutup dan fokus lanjut ke elemen berikutnya.
        closeMenu(false);
        return;
    }

    // Type-ahead: satu huruf memindah fokus ke item berikutnya yang diawali huruf itu.
    if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const char = event.key.toLowerCase();
      for (let step = 1; step <= items.length; step++) {
        const item = items[(current + step) % items.length];
        if (item?.textContent?.trim().toLowerCase().startsWith(char)) {
          item.focus();
          break;
        }
      }
    }
  };

  return (
    <div
      ref={(el) => {
        menuRef.current = el;
      }}
      id={`${baseId}-menu`}
      role="menu"
      aria-labelledby={`${baseId}-button`}
      tabIndex={-1}
      hidden={!open}
      data-state={open ? "open" : "closed"}
      {...rest}
      onKeyDown={handleKeyDown}
    />
  );
}

export interface MenuItemProps extends Omit<HTMLAttributes<HTMLElement>, "onSelect"> {
  /** Dipanggil saat item dipilih (klik, Enter, Spasi). `event.preventDefault()` membuat menu tetap terbuka. */
  onSelect?: (event: Event) => void;
  /** Tetap bisa difokus (agar pengguna tahu item itu ada), tapi tidak bisa dipilih. */
  disabled?: boolean;
}

export function MenuItem({
  onSelect,
  disabled = false,
  onClick,
  onKeyDown,
  onKeyUp,
  onMouseMove,
  ...rest
}: MenuItemProps) {
  const { closeMenu } = useMenuContext("MenuItem");

  const activate = () => {
    if (disabled) return;
    const event = new Event("fet-menu-select", { cancelable: true });
    onSelect?.(event);
    if (!event.defaultPrevented) closeMenu(true);
  };

  return (
    <div
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled || undefined}
      data-disabled={disabled ? "" : undefined}
      {...rest}
      onClick={(event: MouseEvent<HTMLElement>) => {
        onClick?.(event);
        if (!event.defaultPrevented) activate();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === "Enter") {
          event.preventDefault();
          activate();
        } else if (event.key === " ") {
          // Spasi dieksekusi saat keyup, sama seperti <button> native (Enter saat keydown).
          // Di sini cukup cegah scroll halaman.
          event.preventDefault();
        }
      }}
      onKeyUp={(event: KeyboardEvent<HTMLElement>) => {
        onKeyUp?.(event);
        if (!event.defaultPrevented && event.key === " ") activate();
      }}
      onMouseMove={(event) => {
        onMouseMove?.(event);
        // Hover memindah fokus, supaya keyboard dan mouse tidak menunjuk dua item berbeda.
        if (document.activeElement !== event.currentTarget) event.currentTarget.focus();
      }}
    />
  );
}
