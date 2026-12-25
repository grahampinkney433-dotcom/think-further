import { defineConfig, devices } from "@playwright/test";

const env = { ...(process.env as Record<string, string>), NODE_ENV: "production" as const };
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  workers: 3,
  fullyParallel: true,
  reporter: [["list"]],
  use: { actionTimeout: 12_000, baseURL: "http://localhost:3000", trace: "off" },
  projects: [{ name: "desktop", use: { actionTimeout: 12_000, ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "npx tsx tests/mocks/server.ts", port: 4010, reuseExistingServer: true },
    { command: "npm run start", port: 3000, reuseExistingServer: true, env, timeout: 60_000 },
  ],
});
