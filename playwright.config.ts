import { defineConfig } from "@playwright/test";

/**
 * Drives the built interface in Edge, the browser engine the Windows app runs on. The desktop
 * side is replaced by `tests/ui/fakeDesktop.ts`, so no real messages are ever involved.
 */
export default defineConfig({
  testDir: "tests/ui",
  globalSetup: "./tests/ui/buildEditions.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  timeout: 20_000,
  expect: { timeout: 4_000 },
  use: {
    channel: "msedge",
    viewport: { width: 1040, height: 720 },
    locale: "en-GB",
    trace: "retain-on-failure",
  },
});
