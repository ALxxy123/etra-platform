import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./apps/web/private-tests",
  testMatch: "live-classroom-real.e2e.ts",
  workers: 1,
  outputDir:
    process.env.LIVE_CLASSROOM_PRIVATE_OUTPUT ??
    "tmp/classroom-private-results",
  retries: 0,
  timeout: 120_000,
  reporter: "list",
  use: {
    browserName: "chromium",
    headless: true,
    trace: "off", // Signalling URLs and authenticated requests must not be persisted.
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--auto-select-tab-capture-source-by-title=ETRA private classroom capture",
        "--autoplay-policy=no-user-gesture-required",
      ],
    },
  },
});
