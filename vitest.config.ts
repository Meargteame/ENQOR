import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"] },
  // Same JSX runtime as Next.js, so components can be rendered in tests.
  esbuild: { jsx: "automatic" },
  // Page styles aren't tested, and Next's PostCSS setup isn't one Vite can read.
  css: { postcss: { plugins: [] } },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/server-only-stub.ts"),
    },
  },
});
