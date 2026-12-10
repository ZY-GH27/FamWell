import { defineConfig } from '@playwright/test'

const origin = process.env.FAMWELL_E2E_WEB_ORIGIN ?? 'http://127.0.0.1:7100'
const api = process.env.FAMWELL_E2E_API_ORIGIN ?? 'http://localhost:8000'

export default defineConfig({
  testDir: './e2e/integration',
  outputDir: 'test-results/integration',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: origin,
    channel: 'chrome',
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `cross-env VITE_USE_MOCK=false VITE_API_BASE_URL=${api} pnpm dev --host 127.0.0.1 --port ${new URL(origin).port} --strictPort`,
    url: origin,
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
