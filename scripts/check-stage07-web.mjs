import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const requireFrontend = createRequire(new URL('../frontend/package.json', import.meta.url))
const { chromium } = requireFrontend('@playwright/test')
const origin = new URL(process.env.FAMWELL_E2E_WEB_ORIGIN ?? 'http://127.0.0.1:18707')
assert.equal(origin.hostname, '127.0.0.1')
const project = fileURLToPath(new URL('../frontend/dist/', import.meta.url))
const password = process.env.STAGE07_DEMO_PASSWORD
assert(password, 'Provide STAGE07_DEMO_PASSWORD in the environment')

const syntheticFingerprints = []

async function scan(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  let fileCount = 0
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      fileCount += await scan(path)
      continue
    }
    assert.doesNotMatch(entry.name, /_mock|msw|mockServiceWorker/i)
    const content = await readFile(path, 'utf8')
    assert.doesNotMatch(content, /_mock|msw|mockServiceWorker/i, entry.name)
    if (content.includes('合成资料（仅组件演示）')) syntheticFingerprints.push(entry.name)
    fileCount += 1
  }
  return fileCount
}

const browser = await chromium.launch({ channel: process.env.STAGE07_BROWSER ?? 'chrome' })
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
const page = await context.newPage()
const errors = []
const warnings = []
const failedAssets = []
const apiOrigins = new Set()
const redirectsAfterRefresh = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', message => {
  if (message.type() === 'error') errors.push(message.text())
  if (message.type() === 'warning') warnings.push(message.text())
})
page.on('response', response => {
  const url = new URL(response.url())
  if (url.pathname.startsWith('/api/')) apiOrigins.add(url.origin)
  if (url.pathname.startsWith('/assets/') && response.status() >= 400) failedAssets.push(url.pathname)
})
try {
  const assetCount = await scan(project)
  const pathChecks = ['/reports/upload', '/medications/calendar', '/metrics/trends', '/follow-ups/calendar', '/agent/result']
  const index = await context.request.get(new URL('/', origin).href)
  assert.equal(index.status(), 200)
  const html = await index.text()
  assert.match(html, /id="root"/)
  for (const path of pathChecks) {
    const route = await context.request.get(new URL(path, origin).href)
    assert.equal(route.status(), 200)
    assert.equal(await route.text(), html)
  }
  const servedAssets = []
  for (const [, src] of html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)) {
    const response = await context.request.get(new URL(src, origin).href)
    assert.equal(response.status(), 200)
    const expected = src.endsWith('.js') ? /javascript/ : src.endsWith('.css') ? /text\/css/ : /image\/svg\+xml/
    assert.match(response.headers()['content-type'], expected)
    servedAssets.push(src)
  }
  assert(servedAssets.some(src => src.endsWith('.js')) && servedAssets.some(src => src.endsWith('.css')))
  for (const path of ['/assets/missing-stage07.js', '/_mock', '/_mock/health', '/mockServiceWorker.js', '/api/v1/_mock/health']) {
    assert.equal((await context.request.get(new URL(path, origin).href)).status(), 404, path)
  }
  await page.goto(new URL('/login', origin).href)
  const login = async (landing, verifyDashboard = false) => {
    await page.getByLabel('登录账号', { exact: true }).fill('zhangjianguo')
    await page.getByLabel('登录口令', { exact: true }).fill(password)
    const dashboard = verifyDashboard
      ? page.waitForResponse(response => /\/dashboard$/.test(new URL(response.url()).pathname)) : null
    const submit = async () => {
      const authentication = page.waitForResponse(response => /\/auth\/login$/.test(new URL(response.url()).pathname))
      await page.getByRole('button', { name: '登录', exact: true }).click()
      return authentication
    }
    let authentication = await submit()
    if (authentication.status() === 429) {
      const retryAfter = Number(authentication.headers()['retry-after']) || 60
      await new Promise(resolve => setTimeout(resolve, retryAfter * 1000))
      authentication = await submit()
    }
    assert.equal(authentication.status(), 200)
    await page.waitForURL(url => url.pathname === landing)
    if (!dashboard) return
    const response = await dashboard
    assert.equal(response.status(), 200)
    const body = await response.json()
    assert.equal(body.code, 0)
    assert.equal(body._mock, undefined)
  }
  await login('/', true)
  for (const path of pathChecks) {
    await page.evaluate(path => {
      window.history.pushState({}, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, path)
    await page.waitForURL(url => url.pathname === path)
    const response = await page.reload()
    assert.equal(response.status(), 200)
    await page.waitForURL(url => url.pathname === '/login')
    redirectsAfterRefresh.push(path)
    await login(path)
  }
  await page.evaluate(() => {
    window.history.pushState({}, '', '/states')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.waitForURL(url => url.pathname === '/states')
  await page.locator('.app-content').waitFor()
  const stateOutcome = await Promise.race([
    page.getByRole('heading', { level: 2, name: '页面不存在', exact: true }).waitFor().then(() => 'not_found'),
    page.getByRole('heading', { level: 2, name: '状态与安全组件', exact: true }).waitFor().then(() => 'gallery'),
  ])
  const hasSyntheticStateGallery = stateOutcome === 'gallery'
  const serviceWorkers = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
  assert.equal(serviceWorkers, 0)
  assert.deepEqual([...apiOrigins], [origin.origin])
  console.log(JSON.stringify({ browser: browser.version(), assetCount, servedAssets, pathChecks, redirectsAfterRefresh,
    stateOutcome, hasSyntheticStateGallery, syntheticFingerprints, serviceWorkers, apiOrigins: [...apiOrigins], failedAssets, errors, warnings }, null, 2))
  assert.deepEqual(failedAssets, [])
  assert.deepEqual(errors, [])
  if (process.argv.includes('--release')) {
    assert.equal(hasSyntheticStateGallery, false, 'The production bundle still exposes the synthetic state gallery')
    assert.deepEqual(syntheticFingerprints, [], 'The production bundle includes synthetic Agent examples')
  }
} finally {
  await browser.close()
}
