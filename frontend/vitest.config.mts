import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    // même alias que tsconfig.json : "@/lib/..." → src/lib/...
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // logique pure + IndexedDB simulée : pas besoin de DOM
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // installe une IndexedDB en mémoire (fake-indexeddb) avant chaque fichier de test
    setupFiles: ["src/test/setup.ts"],
    restoreMocks: true,
  },
})
