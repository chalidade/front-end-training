import { useState } from "react";

/**
 * Nilai **berbeda** sebelumnya dari `value` (`undefined` sampai `value` berubah pertama kali).
 *
 * Memakai pola "menyimpan informasi dari render sebelumnya" dari dokumentasi React: state
 * diperbarui saat render ketika nilainya berubah. Versi lama memakai `useRef` + `useEffect`
 * dan membaca `ref.current` saat render, yang tidak dianjurkan dan tidak cocok dengan React
 * Compiler. Versi itu juga mengembalikan nilai yang sama dengan `value` setelah re-render
 * yang tidak mengubah `value`.
 */
export function usePrevious<T>(value: T): T | undefined {
  const [state, setState] = useState<{ current: T; previous: T | undefined }>({
    current: value,
    previous: undefined,
  });
  if (!Object.is(state.current, value)) {
    setState({ current: value, previous: state.current });
    return state.current;
  }
  return state.previous;
}
