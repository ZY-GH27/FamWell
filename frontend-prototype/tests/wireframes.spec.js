import { test, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { pages } from '../src/pages.js'

const directory = path.dirname(fileURLToPath(import.meta.url))
const screenshotDirectory = path.resolve(directory, '../../docs/design/wireframes')
const routes = Object.keys(pages)

function fileSlug(route) {
  return route === '/' ? 'home' : route.replace(/^\//, '').replaceAll('/', '-')
}

test.beforeAll(async () => {
  await mkdir(screenshotDirectory, { recursive: true })
})

test.beforeEach(async ({ page }) => {
  page.__consoleErrors = []
  page.__failedResponses = []
  page.on('console', (message) => {
    if (message.type() === 'error') page.__consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => page.__consoleErrors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) {
      page.__failedResponses.push(`${response.status()} ${response.url()}`)
    }
  })
})

test.afterEach(async ({ page }) => {
  expect(
    {
      consoleErrors: page.__consoleErrors,
      failedResponses: page.__failedResponses,
    },
    '浏览器 console、pageerror 与资源 4xx/5xx 均应为空',
  ).toEqual({ consoleErrors: [], failedResponses: [] })
})

for (const route of routes) {
  test(`桌面线框：${route}`, async ({ page }) => {
    await page.goto(`/#${route}`)
    await expect(page.locator('#prototype-main h1')).toBeVisible()
    await expect(page.locator('.prototype-stamp')).toContainText('合成原型')
    await expect(page.locator('.disclaimer')).toHaveText(
      '本系统为健康管理辅助工具，不能替代医生诊断和治疗。',
    )

    const internalTargets = await page.locator('#prototype-main a[href^="#/"]').evaluateAll(
      (anchors) => anchors.map((anchor) => anchor.getAttribute('href').slice(1)),
    )
    for (const target of internalTargets) expect(routes, `无效内部链接：${target}`).toContain(target)

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    )
    expect(hasHorizontalOverflow, '桌面页面不得横向溢出').toBe(false)
    await page.screenshot({
      path: path.join(screenshotDirectory, `${fileSlug(route)}-desktop.png`),
      fullPage: true,
      animations: 'disabled',
    })
  })
}

test('全部桌面导航项均可点击到达', async ({ page }) => {
  await page.goto('/#/')
  for (const route of routes) {
    const link = page.locator(`#desktop-nav a[href="#${route}"]`)
    await link.click()
    await expect(page).toHaveURL(new RegExp(`#${route.replaceAll('/', '\\/')}$`))
    await expect(page.locator('#prototype-main h1')).toBeVisible()
    await expect(link).toHaveAttribute('aria-current', 'page')
  }
})

const mobileRoutes = [
  '/',
  '/reports/confirm',
  '/medications/instructions',
  '/metrics/entry',
  '/follow-ups/tasks',
  '/visit-package',
]

for (const route of mobileRoutes) {
  test(`窄屏线框：${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`/#${route}`)
    await expect(page.locator('.mobile-nav')).toBeVisible()
    await expect(page.locator('#prototype-main h1')).toBeVisible()
    const dimensions = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }))
    expect(dimensions.scrollWidth, '375px 页面不得横向溢出').toBeLessThanOrEqual(dimensions.viewport)
    await page.screenshot({
      path: path.join(screenshotDirectory, `${fileSlug(route)}-mobile.png`),
      fullPage: true,
      animations: 'disabled',
    })
  })
}

test('移动导航可通过键盘展开并跳转', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#/')
  const summary = page.locator('.mobile-nav summary')
  await summary.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#mobile-nav-links')).toBeVisible()
  await page.locator('#mobile-nav-links a[href="#/reports/confirm"]').click()
  await expect(page.locator('#prototype-main h1')).toHaveText('OCR 原文与字段确认')
  await expect(page.locator('.mobile-nav')).not.toHaveAttribute('open', '')
})

test('老人模式可切换且具有可见焦点', async ({ page }) => {
  await page.goto('/#/')
  const toggle = page.locator('#elder-toggle')
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveClass('elder-mode')
  await expect(toggle).toBeFocused()
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('18px')
  await page.screenshot({
    path: path.join(screenshotDirectory, 'home-elder-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})

for (const viewport of [
  { name: 'desktop', width: 1440, height: 1000 },
  { name: 'mobile', width: 375, height: 812 },
]) {
  test(`紧急中断层 ${viewport.name}：中性背景、文案、焦点与中断行为`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto('/#/metrics/abnormal')
    const trigger = page.locator('[data-open-emergency]').first()
    await trigger.focus()
    await page.keyboard.press('Enter')

    const dialog = page.locator('#emergency-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('h1')).toHaveText('紧急：请立即拨打 120 或前往急诊')
    await expect(dialog.locator('#emergency-description')).toHaveText(
      '检测到可能的紧急信号，请立即拨打 120 或前往急诊。',
    )
    await expect(dialog.locator('a[href="tel:120"]')).toBeVisible()
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
      '打开后焦点必须位于紧急模态内',
    ).toBe(true)
    expect(await dialog.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
      await page.locator('body').evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    const dimensions = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }))
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.viewport)
    await page.screenshot({
      path: path.join(screenshotDirectory, `emergency-${viewport.name}.png`),
      fullPage: false,
      animations: 'disabled',
    })

    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(trigger).toBeFocused()
    await trigger.click()
    await dialog.locator('[data-close-emergency]').click()
    await expect(dialog).not.toBeVisible()
    await expect(trigger).toBeFocused()
  })
}

const coreJourneys = [
  {
    name: '报告到复查与资料包',
    start: '/reports/upload',
    steps: [
      '/reports/confirm',
      '/reports/interpretation',
      '/follow-ups/tasks',
      '/follow-ups/questionnaire',
      '/follow-ups/summary',
      '/weekly',
      '/visit-package',
    ],
  },
  {
    name: '医嘱到依从性',
    start: '/medications/instructions',
    steps: ['/medications/calendar', '/medications/checkins', '/medications/adherence', '/weekly'],
  },
  {
    name: '监测到异常与趋势',
    start: '/metrics/entry',
    steps: ['/metrics/abnormal', '/metrics/trends'],
  },
  {
    name: '随访计划到周报',
    start: '/follow-ups/calendar',
    steps: ['/follow-ups/tasks', '/follow-ups/questionnaire', '/follow-ups/summary', '/weekly'],
  },
]

for (const journey of coreJourneys) {
  test(`核心场景点击路径：${journey.name}`, async ({ page }) => {
    await page.goto(`/#${journey.start}`)
    for (const target of journey.steps) {
      await page.locator(`#prototype-main a[href="#${target}"]`).first().click()
      await expect(page.locator('#prototype-main h1')).toBeVisible()
      await expect(page.locator(`#desktop-nav a[href="#${target}"]`)).toHaveAttribute(
        'aria-current',
        'page',
      )
    }
  })
}

test('未知路由进入 404 且可恢复', async ({ page }) => {
  await page.goto('/#/not-a-real-page')
  await expect(page.locator('#prototype-main h1')).toHaveText('页面不存在')
  await page.locator('#prototype-main a[href="#/"]').click()
  await expect(page.locator('#prototype-main h1')).toHaveText('张家 · 家庭首页')
})

for (const width of [375, 768, 1024, 1440]) {
  test(`全部页面在 ${width}px 断点无横向页面溢出`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height: 900 })
    for (const route of routes) {
      await page.goto(`/#${route}`)
      await expect(page.locator('#prototype-main h1')).toBeVisible()
      const dimensions = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }))
      expect(
        dimensions.scrollWidth,
        `${route} 在 ${width}px 下不得产生横向页面滚动`,
      ).toBeLessThanOrEqual(dimensions.viewport)
    }
  })
}

test('首页本地资源与加载计时计数', async ({ page }) => {
  const requestUrls = []
  page.on('request', (request) => requestUrls.push(request.url()))
  await page.goto('/#/', { waitUntil: 'load' })
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0]
    const resources = performance.getEntriesByType('resource')
    return {
      request_count: resources.length + 1,
      transfer_bytes:
        navigation.transferSize + resources.reduce((sum, entry) => sum + entry.transferSize, 0),
      dom_content_loaded_ms: Math.round(navigation.domContentLoadedEventEnd),
      load_ms: Math.round(navigation.loadEventEnd),
    }
  })
  console.log(`WIREFRAME_METRICS ${JSON.stringify(metrics)}`)
  expect(metrics.request_count).toBeLessThanOrEqual(10)
  expect(metrics.dom_content_loaded_ms).toBeGreaterThanOrEqual(0)
  expect(requestUrls.every((url) => url.startsWith('http://127.0.0.1:7100'))).toBe(true)
})
