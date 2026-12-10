import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from '@playwright/test'

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const evidence = path.resolve(frontend, '../docs/handoff/FE-02-evidence')
await mkdir(evidence, { recursive: true })

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--auto-open-devtools-for-tabs', '--start-maximized'],
})
try {
  const context = await browser.newContext({ viewport: null })
  const page = await context.newPage()
  const requests = []
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.origin === 'http://localhost:8000' && response.request().method() !== 'OPTIONS') {
      requests.push({
        method: response.request().method(),
        path: url.pathname,
        status: response.status(),
        request_id: response.headers()['x-request-id'],
      })
    }
  })
  await page.goto('http://127.0.0.1:7100/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()

  // 浏览器原生 DevTools 需要系统输入，而非发给页面渲染器的 CDP 键盘事件。
  execFileSync('python', [path.join(frontend, 'scripts/devtools-network.py')])
  await page.getByLabel('登录账号', { exact: true }).fill('zhangming')
  await page.getByLabel('登录口令', { exact: true }).fill('FamWell-Local-Demo-02!')
  const dashboardResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith('/dashboard') && response.status() === 200,
  )
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await dashboardResponse
  await expect(page.locator('.dashboard-card')).toHaveCount(5)
  await expect(page.locator('.home-hero__status .risk-tag')).toBeVisible()
  await page.waitForTimeout(800)

  const screenshot = path.join(evidence, 'network-devtools.png').replaceAll('\\', '/')
  execFileSync('python', [
    '-c',
    `from PIL import ImageGrab; ImageGrab.grab().save(r'${screenshot}')`,
  ])
  await page.screenshot({ path: path.join(evidence, 'family-home-desktop.png'), fullPage: true })
  await writeFile(
    path.join(evidence, 'network-requests.json'),
    JSON.stringify(requests, null, 2),
    'utf8',
  )
  console.log(JSON.stringify({ screenshot, request_count: requests.length }, null, 2))
} finally {
  await browser.close()
}
