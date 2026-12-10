import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/mock',
  testIgnore: [
    '**/emergency/**',
    '**/integration/**',
    '**/medication-ui/**',
    '**/compatibility/**',
    '**/production/**',
  ],
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 45_000,
  use: {
    baseURL: 'http://127.0.0.1:7100',
    channel: 'chrome',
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
