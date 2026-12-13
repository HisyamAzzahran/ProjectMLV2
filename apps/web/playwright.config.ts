import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.SAEWS_BROWSER_CHANNEL || "chrome",
    baseURL: process.env.SAEWS_WEB_URL || "http://127.0.0.1:3000",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
});
