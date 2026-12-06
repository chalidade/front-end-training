# Toolkit

Toolkit adalah package npm kecil yang lahir dari materi roadmap. Setiap package punya dua tujuan:

1. **Dipakai** di project nyata: kecil, tanpa dependensi, dengan type TypeScript yang lengkap.
2. **Dipelajari**: source-nya sengaja ditulis pendek dan mudah dibaca, dan setiap fungsi
   terhubung ke tahap roadmap yang menjelaskan konsepnya.

## Daftar package

| Package | Isi | Status |
| --- | --- | --- |
| [`@chalidade/utils`](/toolkit/utils) | `debounce`, `throttle`, `cx`, `clamp` | ✅ siap, belum dipublish ke npm |
| [`@chalidade/tokens`](/toolkit/tokens) | Design tokens (warna, spacing, tipografi) sebagai CSS variables + TS | ✅ siap, belum dipublish ke npm |
| [`@chalidade/react-hooks`](/toolkit/react-hooks) | `useDebouncedValue`, `useMediaQuery`, `useLocalStorage`, `useIntersectionObserver`, … | ✅ siap, belum dipublish ke npm |
| [`@chalidade/fetch`](/toolkit/fetch) | `fetchWithRetry`: timeout, retry dengan backoff + jitter, `Retry-After` | ✅ siap, belum dipublish ke npm |
| [`@chalidade/security-headers`](/toolkit/security-headers) | Preset header keamanan (CSP strict, HSTS, Permissions-Policy) untuk Next.js / Vite / Express | ✅ siap, belum dipublish ke npm |
| [`@chalidade/http-cache-presets`](/toolkit/http-cache-presets) | Builder dan preset `Cache-Control` (aset ber-hash, HTML, API, data sensitif) | ✅ siap, belum dipublish ke npm |
| [`@chalidade/eslint-config`](/toolkit/eslint-config) | Flat config ESLint bersama: JS + TS, React Hooks dan type-aware opsional, aman dengan Prettier | ✅ siap, belum dipublish ke npm |
| [`@chalidade/ui`](/toolkit/ui) | Komponen React aksesibel dan headless sesuai APG: Tabs, Dialog, Combobox (Menu, … menyusul) | 🚧 Tabs, Dialog, dan Combobox siap, belum dipublish ke npm |
| [`@chalidade/elements`](/toolkit/elements) | Web Components tanpa dependensi untuk HTML biasa (progressive enhancement): `<fet-tabs>`, `<fet-rating>` | 🚧 `<fet-tabs>` dan `<fet-rating>` siap, belum dipublish ke npm |

## Prinsip

- **Tanpa dependensi runtime** sebisa mungkin.
- **Tree-shakeable**: ESM + `sideEffects: false`.
- **Teruji**: setiap fungsi punya test (Vitest).
- **Aksesibel**: komponen UI mengikuti [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/).

## Mengembangkan secara lokal

```bash
git clone https://github.com/chalidade/front-end-training
cd fet
pnpm install
pnpm test        # jalankan semua test
pnpm build       # build ESM + CJS + .d.ts
pnpm docs:dev    # jalankan situs dokumentasi ini secara lokal
```
