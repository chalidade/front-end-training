import {
  createContext,
  useCallback,
  useContext,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent,
} from "react";

/**
 * Tabs mengikuti pola WAI-ARIA APG "Tabs":
 * https://www.w3.org/WAI/ARIA/apg/patterns/tabs/
 *
 * Komponen ini headless: hanya struktur, ARIA, fokus, dan keyboard. Tampilan diatur lewat
 * className dan atribut `data-state="active" | "inactive"` / `data-orientation`.
 */

type Orientation = "horizontal" | "vertical";

interface TabsContextValue {
  baseId: string;
  value: string;
  select: (value: string) => void;
  orientation: Orientation;
  activation: "automatic" | "manual";
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabsContext(component: string): TabsContextValue {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error(`<${component}> harus berada di dalam <Tabs>`);
  return ctx;
}

// value dipakai di id elemen, jadi karakter selain huruf/angka/-/_ diganti.
const idFor = (baseId: string, kind: "tab" | "panel", value: string) =>
  `${baseId}-${kind}-${value.replace(/[^\w-]/g, "_")}`;

export interface TabsProps extends Omit<HTMLAttributes<HTMLDivElement>, "defaultValue" | "onChange"> {
  /** Tab yang aktif (controlled). */
  value?: string;
  /** Tab yang aktif pertama kali (uncontrolled). */
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Arah panah: kiri/kanan untuk horizontal, atas/bawah untuk vertical. Default horizontal. */
  orientation?: Orientation;
  /**
   * `automatic` (default): panah langsung memilih tab. `manual`: panah hanya memindah fokus,
   * Enter/Spasi yang memilih. Pakai manual kalau isi panel berat dimuat.
   */
  activation?: "automatic" | "manual";
}

export function Tabs({
  value: controlled,
  defaultValue = "",
  onValueChange,
  orientation = "horizontal",
  activation = "automatic",
  ...rest
}: TabsProps) {
  const baseId = useId();
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const value = controlled ?? uncontrolled;
  const select = useCallback(
    (next: string) => {
      if (controlled === undefined) setUncontrolled(next);
      onValueChange?.(next);
    },
    [controlled, onValueChange],
  );

  return (
    <TabsContext.Provider value={{ baseId, value, select, orientation, activation }}>
      <div data-orientation={orientation} {...rest} />
    </TabsContext.Provider>
  );
}

export type TabListProps = HTMLAttributes<HTMLDivElement>;

const NEXT: Record<Orientation, string> = { horizontal: "ArrowRight", vertical: "ArrowDown" };
const PREV: Record<Orientation, string> = { horizontal: "ArrowLeft", vertical: "ArrowUp" };

/** Wadah tab. Beri `aria-label` atau `aria-labelledby` supaya pembaca layar tahu isinya. */
export function TabList({ onKeyDown, ...rest }: TabListProps) {
  const { orientation, activation, select } = useTabsContext("TabList");

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'),
    );
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;

    let next: number;
    if (event.key === NEXT[orientation]) next = (current + 1) % tabs.length;
    else if (event.key === PREV[orientation]) next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;

    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    target.focus();
    if (activation === "automatic" && target.dataset.value !== undefined) select(target.dataset.value);
  };

  return (
    <div
      role="tablist"
      aria-orientation={orientation}
      data-orientation={orientation}
      onKeyDown={handleKeyDown}
      {...rest}
    />
  );
}

export interface TabProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  value: string;
}

export function Tab({ value, onClick, disabled, ...rest }: TabProps) {
  const ctx = useTabsContext("Tab");
  const selected = ctx.value === value;
  return (
    <button
      type="button"
      role="tab"
      id={idFor(ctx.baseId, "tab", value)}
      aria-selected={selected}
      aria-controls={idFor(ctx.baseId, "panel", value)}
      // Roving tabindex: hanya tab aktif yang bisa dicapai dengan Tab; sisanya lewat panah.
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      data-state={selected ? "active" : "inactive"}
      data-value={value}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) ctx.select(value);
      }}
      {...rest}
    />
  );
}

export interface TabPanelProps extends HTMLAttributes<HTMLDivElement> {
  value: string;
}

/**
 * Panel yang tidak aktif disembunyikan dengan atribut `hidden` tapi tetap ter-mount, jadi
 * state di dalamnya (input, scroll) tidak hilang saat berpindah tab.
 */
export function TabPanel({ value, ...rest }: TabPanelProps) {
  const ctx = useTabsContext("TabPanel");
  const selected = ctx.value === value;
  return (
    <div
      role="tabpanel"
      id={idFor(ctx.baseId, "panel", value)}
      aria-labelledby={idFor(ctx.baseId, "tab", value)}
      // Panel bisa difokus supaya pengguna keyboard bisa langsung ke isinya dengan Tab,
      // seperti contoh APG, terutama kalau panel tidak berisi elemen yang bisa difokus.
      tabIndex={0}
      hidden={!selected}
      data-state={selected ? "active" : "inactive"}
      {...rest}
    />
  );
}
