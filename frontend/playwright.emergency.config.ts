import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e/emergency',
  outputDir: 'test-results/emergency',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 45_000,
  use: {
    baseURL: 'http://127.0.0.1:7101',
    channel: 'chrome',
    viewport: { width: 1440, height: 960 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'cross-env VITE_USE_MOCK=false VITE_API_BASE_URL=http://localhost:8000 pnpm dev --host 127.0.0.1 --port 7101 --strictPort',
    url: 'http://127.0.0.1:7101',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
