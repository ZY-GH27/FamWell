import { defineConfig } from '@playwright/test'

// 仅验证 React 页面与接口信封的合成交互；真实后端闭环仍使用 integration 配置。
export default defineConfig({
  testDir: './e2e/medication-ui',
  outputDir: 'test-results/medication-ui',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: 'http://127.0.0.1:7102',
    channel: 'chrome',
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 12_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'cross-env VITE_USE_MOCK=false VITE_API_BASE_URL=http://localhost:8000 pnpm dev --host 127.0.0.1 --port 7102 --strictPort',
    url: 'http://127.0.0.1:7102',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
