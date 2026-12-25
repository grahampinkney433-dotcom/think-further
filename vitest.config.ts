import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@config": fileURLToPath(new URL("./config", import.meta.url)), "@brand": fileURLToPath(new URL("./brand", import.meta.url)), "@": fileURLToPath(new URL("./src", import.meta.url)) };
export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.{ts,tsx}"], setupFiles: ["tests/env.ts"] } },
      {
        resolve: { alias },
        test: { name: "db", include: ["tests/db/**/*.test.ts"], setupFiles: ["tests/env.ts"], globalSetup: ["tests/db/setup.ts"], fileParallelism: false, testTimeout: 60_000, hookTimeout: 60_000 },
      },
    ],
  },
});
