import { defineConfig, devices } from "@playwright/test";

const ORIGIN = `http://127.0.0.1:${process.env.PORT || "3000"}`;
const NOTHING_LISTENS = "http://127.0.0.1:9";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e/.artifacts/results",
  workers: 1,
  fullyParallel: false,
  reporter: "list",
  use: {
    baseURL: ORIGIN,
    locale: "en-US",
    timezoneId: "UTC",
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev",
    url: ORIGIN,
    reuseExistingServer: false,
    env: { BACKEND_ORIGIN: NOTHING_LISTENS },
  },
});
