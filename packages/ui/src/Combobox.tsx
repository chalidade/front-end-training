import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type LabelHTMLAttributes,
  type MutableRefObject,
  type ReactNode,
} from "react";

/**
 * Combobox mengikuti pola WAI-ARIA APG "Editable Combobox With List Autocomplete":
 * https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-autocomplete-list/
 *
 * Headless dan tidak memfilter sendiri: kamu memegang teks input (`inputValue`) dan merender
 * opsi yang cocok. Dengan begitu filter lokal, fuzzy search, atau request ke server sama saja.
 * Fokus DOM selalu tetap di input; opsi yang "aktif" ditandai dengan `aria-activedescendant`.
 */

interface ComboboxContextValue {
  baseId: string;
  inputRef: MutableRefObject<HTMLInputElement | null>;
  listboxRef: MutableRefObject<HTMLElement | null>;
  open: boolean;
  setOpen: (open: boolean) => void;
  value: string | null;
  inputValue: string;
  setInputValue: (text: string) => void;
  activeValue: string | null;
  setActiveValue: (value: string | null) => void;
  select: (value: string, label: string) => void;
  clear: () => void;
  restoreInput: () => void;
}

const ComboboxContext = createContext<ComboboxContextValue | null>(null);

function useComboboxContext(component: string): ComboboxContextValue {
  const ctx = useContext(ComboboxContext);
  if (!ctx) throw new Error(`<${component}> harus berada di dalam <Combobox>`);
  return ctx;
}

const idFor = (baseId: string, kind: "input" | "label" | "listbox" | "option", value = "") =>
  `${baseId}-${kind}${value ? `-${value.replace(/[^\w-]/g, "_")}` : ""}`;

export interface ComboboxProps {
  /** Nilai opsi yang terpilih (controlled). `null` berarti belum ada. */
  value?: string | null;
  /** Nilai terpilih pertama kali (uncontrolled). */
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  /** Teks di input (controlled). Pakai ini untuk memfilter opsi. */
  inputValue?: string;
  /** Teks awal di input (uncontrolled). Biasanya label dari `defaultValue`. */
  defaultInputValue?: string;
  onInputValueChange?: (text: string) => void;
  children?: ReactNode;
}

export function Combobox({
  value: controlledValue,
  defaultValue = null,
  onValueChange,
  inputValue: controlledInput,
  defaultInputValue = "",
  onInputValueChange,
  children,
}: ComboboxProps) {
  const baseId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxRef = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeValue, setActiveValue] = useState<string | null>(null);
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [uncontrolledInput, setUncontrolledInput] = useState(defaultInputValue);
  // Label opsi terpilih disimpan sendiri, karena opsinya bisa sudah tersaring dari daftar.
  const selectedLabel = useRef(defaultInputValue);

  const value = controlledValue === undefined ? uncontrolledValue : controlledValue;
  const inputValue = controlledInput ?? uncontrolledInput;

  const setInputValue = useCallback(
    (text: string) => {
      if (controlledInput === undefined) setUncontrolledInput(text);
      onInputValueChange?.(text);
    },
    [controlledInput, onInputValueChange],
  );
  const setValue = useCallback(
    (next: string | null) => {
      if (controlledValue === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    [controlledValue, onValueChange],
  );

  const select = useCallback(
    (next: string, label: string) => {
      selectedLabel.current = label;
      setValue(next);
      setInputValue(label);
      setOpen(false);
      setActiveValue(null);
    },
    [setValue, setInputValue],
  );
  const clear = useCallback(() => {
    selectedLabel.current = "";
    if (value !== null) setValue(null);
    setInputValue("");
  }, [value, setValue, setInputValue]);
  // Pilihan harus dari daftar: teks yang tidak dipilih dikembalikan ke label terakhir.
  const restoreInput = useCallback(() => {
    if (inputValue !== selectedLabel.current) setInputValue(selectedLabel.current);
  }, [inputValue, setInputValue]);

  const close = useCallback((next: boolean) => {
    setOpen(next);
    if (!next) setActiveValue(null);
  }, []);

  return (
    <ComboboxContext.Provider
      value={{
        baseId,
        inputRef,
        listboxRef,
        open,
        setOpen: close,
        value,
        inputValue,
        setInputValue,
        activeValue,
        setActiveValue,
        select,
        clear,
        restoreInput,
      }}
    >
      {children}
    </ComboboxContext.Provider>
  );
}

export type ComboboxLabelProps = LabelHTMLAttributes<HTMLLabelElement>;

export function ComboboxLabel(props: ComboboxLabelProps) {
  const { baseId } = useComboboxContext("ComboboxLabel");
  return <label id={idFor(baseId, "label")} htmlFor={idFor(baseId, "input")} {...props} />;
}

export type ComboboxInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue">;

/** Opsi yang bisa dipilih, sesuai urutan DOM. Dibaca saat tombol ditekan, jadi selalu terkini. */
function enabledOptions(listbox: HTMLElement | null): HTMLElement[] {
  return Array.from(listbox?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).filter(
    (el) => el.getAttribute("aria-disabled") !== "true",
  );
}

export function ComboboxInput({ onChange, onKeyDown, onBlur, onClick, ...rest }: ComboboxInputProps) {
  const ctx = useComboboxContext("ComboboxInput");
  const { baseId, open, activeValue, inputValue, listboxRef, inputRef } = ctx;

  const move = (direction: 1 | -1) => {
    const options = enabledOptions(listboxRef.current);
    if (options.length === 0) return;
    const current = options.findIndex((el) => el.dataset.value === activeValue);
    let next: number;
    if (current === -1) next = direction === 1 ? 0 : options.length - 1;
    else next = (current + direction + options.length) % options.length;
    ctx.setActiveValue(options[next]?.dataset.value ?? null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        if (!open) {
          ctx.setOpen(true);
          // Alt+↓ hanya membuka, tanpa memilih opsi aktif (APG). Listbox selalu ada di DOM
          // (hanya `hidden`), jadi opsinya sudah bisa dibaca di sini.
          if (!event.altKey) move(direction);
          return;
        }
        if (event.altKey && direction === -1) {
          ctx.setOpen(false);
          return;
        }
        move(direction);
        return;
      }
      case "Enter": {
        if (!open || activeValue === null) return;
        const option = enabledOptions(listboxRef.current).find((el) => el.dataset.value === activeValue);
        if (!option) return;
        // Jangan sampai Enter ikut mengirim form saat yang dimaksud memilih opsi.
        event.preventDefault();
        ctx.select(activeValue, option.dataset.label ?? option.textContent ?? "");
        return;
      }
      case "Escape": {
        event.preventDefault();
        if (open) {
          ctx.setOpen(false);
          ctx.restoreInput();
        } else {
          ctx.clear();
        }
        return;
      }
      case "Tab":
        if (open) ctx.setOpen(false);
        return;
    }
  };

  return (
    <input
      ref={inputRef}
      id={idFor(baseId, "input")}
      type="text"
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={open}
      aria-controls={idFor(baseId, "listbox")}
      aria-activedescendant={open && activeValue !== null ? idFor(baseId, "option", activeValue) : undefined}
      autoComplete="off"
      data-state={open ? "open" : "closed"}
      {...rest}
      value={inputValue}
      onChange={(event) => {
        onChange?.(event);
        ctx.setInputValue(event.target.value);
        ctx.setActiveValue(null);
        ctx.setOpen(true);
      }}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        onClick?.(event);
        if (!open) ctx.setOpen(true);
      }}
      onBlur={(event) => {
        onBlur?.(event);
        if (open) ctx.setOpen(false);
        ctx.restoreInput();
      }}
    />
  );
}

export type ComboboxListboxProps = HTMLAttributes<HTMLElement>;

export function ComboboxListbox({ children, ...rest }: ComboboxListboxProps) {
  const { baseId, open, listboxRef } = useComboboxContext("ComboboxListbox");
  return (
    <ul
      ref={(el) => {
        listboxRef.current = el;
      }}
      id={idFor(baseId, "listbox")}
      role="listbox"
      aria-labelledby={idFor(baseId, "label")}
      hidden={!open}
      data-state={open ? "open" : "closed"}
      {...rest}
    >
      {children}
    </ul>
  );
}

export interface ComboboxOptionProps extends Omit<HTMLAttributes<HTMLLIElement>, "children"> {
  value: string;
  /** Teks yang masuk ke input saat dipilih. Default: teks isi opsi. */
  label?: string;
  disabled?: boolean;
  children?: ReactNode;
}

export function ComboboxOption({
  value,
  label,
  disabled = false,
  onMouseDown,
  onMouseMove,
  onClick,
  ...rest
}: ComboboxOptionProps) {
  const ctx = useComboboxContext("ComboboxOption");
  const ref = useRef<HTMLLIElement>(null);
  const active = ctx.activeValue === value;
  const selected = ctx.value === value;

  // Opsi aktif yang dipilih lewat keyboard harus terlihat di daftar yang bisa di-scroll.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  return (
    <li
      ref={ref}
      id={idFor(ctx.baseId, "option", value)}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-value={value}
      data-label={label}
      data-active={active ? "" : undefined}
      data-state={selected ? "selected" : "unselected"}
      data-disabled={disabled ? "" : undefined}
      {...rest}
      // mousedown di-preventDefault supaya fokus tidak pindah dari input (dan blur tidak menutup
      // daftar sebelum klik tercatat).
      onMouseDown={(event) => {
        onMouseDown?.(event);
        event.preventDefault();
      }}
      onClick={(event) => {
        onClick?.(event);
        if (disabled) return;
        ctx.select(value, label ?? event.currentTarget.textContent ?? "");
        ctx.inputRef.current?.focus();
      }}
      onMouseMove={(event) => {
        onMouseMove?.(event);
        if (!disabled && !active) ctx.setActiveValue(value);
      }}
    />
  );
}
