import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type DialogHTMLAttributes,
  type HTMLAttributes,
  type MouseEvent,
  type SyntheticEvent,
} from "react";

/**
 * Dialog modal mengikuti pola WAI-ARIA APG "Dialog (Modal)":
 * https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
 *
 * Dibangun di atas elemen `<dialog>` native dan `showModal()`. Browser sudah mengurus bagian
 * tersulit: konten di luar dialog menjadi inert (tidak bisa difokus atau diklik), dialog ada di
 * top layer (tidak butuh z-index atau portal), fokus awal, dan Escape. Komponen ini menambahkan
 * yang belum: state React (controlled), label ARIA, klik backdrop, kunci scroll, dan
 * mengembalikan fokus ke pemicu.
 */

interface DialogContextValue {
  titleId: string;
  descriptionId: string;
  close: () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

function useDialogContext(component: string): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error(`<${component}> harus berada di dalam <Dialog>`);
  return ctx;
}

export interface DialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, "open"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tutup saat backdrop diklik. Default `true`; matikan untuk dialog yang berisi form panjang. */
  closeOnBackdropClick?: boolean;
  /** Cegah halaman di belakang ikut ter-scroll. Default `true`. */
  lockScroll?: boolean;
}

export function Dialog({
  open,
  onOpenChange,
  closeOnBackdropClick = true,
  lockScroll = true,
  onCancel,
  onClick,
  children,
  ...rest
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    // Simpan elemen yang terfokus sebelum dibuka, untuk dikembalikan saat ditutup.
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();

    const html = document.documentElement;
    const overflow = html.style.overflow;
    if (lockScroll) html.style.overflow = "hidden";

    return () => {
      if (dialog.open) dialog.close();
      if (lockScroll) html.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open, lockScroll]);

  // Escape memicu event `cancel`. Browser akan langsung menutup dialog, padahal yang berhak
  // menutup adalah state React. Jadi dicegah, lalu diteruskan ke onOpenChange.
  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    onCancel?.(event);
    event.preventDefault();
    onOpenChange(false);
  };

  // Klik di backdrop tercatat sebagai klik pada elemen <dialog> itu sendiri, di luar kotaknya.
  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    onClick?.(event);
    if (!closeOnBackdropClick || event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) onOpenChange(false);
  };

  return (
    <DialogContext.Provider value={{ titleId, descriptionId, close: () => onOpenChange(false) }}>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-state={open ? "open" : "closed"}
        onCancel={handleCancel}
        // Dialog juga bisa tertutup oleh <form method="dialog">; samakan state React-nya.
        onClose={() => {
          if (open) onOpenChange(false);
        }}
        onClick={handleClick}
        {...rest}
      >
        {open ? children : null}
      </dialog>
    </DialogContext.Provider>
  );
}

/** Judul dialog. Wajib ada, karena menjadi nama aksesibel dialog (`aria-labelledby`). */
export function DialogTitle(props: HTMLAttributes<HTMLHeadingElement>) {
  const { titleId } = useDialogContext("DialogTitle");
  return <h2 id={titleId} {...props} />;
}

/** Deskripsi singkat (opsional), dibacakan setelah judul (`aria-describedby`). */
export function DialogDescription(props: HTMLAttributes<HTMLParagraphElement>) {
  const { descriptionId } = useDialogContext("DialogDescription");
  return <p id={descriptionId} {...props} />;
}

/** Tombol yang menutup dialog. */
export function DialogClose({ onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const { close } = useDialogContext("DialogClose");
  return (
    <button
      type="button"
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) close();
      }}
      {...rest}
    />
  );
}
