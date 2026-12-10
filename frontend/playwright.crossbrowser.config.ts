import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e/compatibility',
  outputDir: 'test-results/cross-browser',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 90_000,
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'edge', use: { channel: 'msedge' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
  use: {
    baseURL: 'http://127.0.0.1:7100',
    viewport: { width: 1440, height: 960 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm dev:mock --host 127.0.0.1 --port 7100 --strictPort',
    url: 'http://127.0.0.1:7100',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
