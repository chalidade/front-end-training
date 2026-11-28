import { chalidade } from "@chalidade/eslint-config";

// Repo ini memakai config-nya sendiri. Jalankan lewat `pnpm lint`, yang mem-build
// @chalidade/eslint-config lebih dulu.
export default chalidade({ react: true, ignores: ["docs/.vitepress/dist/**"] });
