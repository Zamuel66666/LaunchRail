import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  testMatch: "**/*.e2e.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3199",
    headless: true,
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node test/e2e/e2e-server.mjs",
      url: "http://127.0.0.1:4199/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command:
        "NEXT_PUBLIC_API_BASE_URL=http://localhost:4199 pnpm --filter @launchrail/web exec next dev --hostname 127.0.0.1 --port 3199",
      url: "http://localhost:3199/api/health",
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
