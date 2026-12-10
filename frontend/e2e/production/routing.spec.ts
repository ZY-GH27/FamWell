import { expect, test, type Page } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'

const familyId = '00000000-0000-4000-8000-000000000001'
const memberId = '00000000-0000-4000-8000-000000000002'
const pageData = { items: [], page: 1, page_size: 100, total: 0 }

function envelope(data: unknown) {
  return { code: 0, message: 'ok', data, request_id: 'fe07-production-route' }
}

async function stubContract(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    let data: unknown = pageData
    if (path.endsWith('/auth/login')) {
      data = { access_token: 'fe07-test-access', refresh_token: 'fe07-test-refresh', token_type: 'Bearer', expires_in: 900 }
    } else if (path.endsWith('/me')) {
      data = { user_id: 'fe07-user', username: 'fe07', display_name: '路由测试', roles: ['self'] }
    } else if (path.endsWith('/families')) {
      data = { ...pageData, items: [{ family_id: familyId, name: '合成路由家庭', created_by: 'fe07-user', created_at: '2026-01-01T00:00:00Z' }] }
    } else if (path.endsWith(`/families/${familyId}/members`)) {
      data = { ...pageData, items: [{ member_id: memberId, family_id: familyId, user_id: 'fe07-user', name: '合成成员', family_role: '本人', access_role: 'self', membership_status: 'active', history_labels: [], birth_date: null, created_at: '2026-01-01T00:00:00Z' }] }
    } else if (path.endsWith(`/members/${memberId}/access`)) {
      data = { member_id: memberId, profile: true, reports: 'active', medications: 'active', metrics: 'active', follow_ups: 'active', notifications: 'active' }
    } else if (path.endsWith('/dashboard')) {
      data = { members: [], medication_plans: [], latest_metrics: [], follow_ups: [], risk_alerts: [], latest_reports: [], risk_level: 'info', need_human_review: false, unavailable_sections: [] }
    } else if (path.endsWith('/metrics/trends')) {
      data = { member_id: memberId, type: 'heart_rate', points: [] }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope(data)) })
  })
}

const cases = [
  ['/', '让每一份健康记录，都接续到下一步照护'],
  ['/reports', '体检报告'],
  ['/medications', '药品与医嘱清单'],
  ['/metrics/trends', '趋势不止一条线，也有依据'],
  ['/agent', 'Agent 助手'],
  ['/tech-view', '多智能体技术视图'],
  ['/states', '页面不存在'],
] as const

for (const [path, heading] of cases) {
  test(`生产包深层路由与重登返回：${path}`, async ({ page }) => {
    const failures = collectRuntimeFailures(page)
    await stubContract(page)
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
    await page.getByRole('textbox', { name: '登录账号' }).fill('fe07-route')
    await page.getByLabel('登录口令').fill('fe07-contract-only')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.locator('#main-content').getByRole('heading', { name: heading, exact: true })).toBeVisible()
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
    await expect(page.locator('#root')).not.toBeEmpty()
    expect(failures).toEqual([])
  })
}

test('生产首屏实际网络与按需加载', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  await stubContract(page)
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const loginResources = await page.evaluate(() =>
    performance.getEntriesByType('resource')
      .filter((entry) => entry.name.includes('/assets/'))
      .map((entry) => entry.name),
  )
  await page.getByRole('textbox', { name: '登录账号' }).fill('fe07-route')
  await page.getByLabel('登录口令').fill('fe07-contract-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.locator('#main-content').getByRole('heading', {
    name: '让每一份健康记录，都接续到下一步照护', exact: true,
  })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    const assets = resources.filter((entry) => entry.name.includes('/assets/'))
    return {
      dom_content_loaded_ms: Math.round(navigation.domContentLoadedEventEnd),
      load_event_ms: Math.round(navigation.loadEventEnd),
      asset_count: assets.length,
      asset_encoded_bytes: assets.reduce((sum, entry) => sum + entry.encodedBodySize, 0),
      asset_decoded_bytes: assets.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
      assets: assets.map((entry) => ({
        name: entry.name.split('/').at(-1),
        encoded_bytes: entry.encodedBodySize,
        duration_ms: Math.round(entry.duration),
      })),
    }
  })
  const report = { ...metrics, login_asset_count: loginResources.length }
  console.log(`PRODUCTION_FIRST_SCREEN ${JSON.stringify(report)}`)
  await testInfo.attach('production-first-screen.json', {
    body: JSON.stringify(report, null, 2), contentType: 'application/json',
  })
  expect(metrics.asset_count).toBeGreaterThan(loginResources.length)
  expect(failures).toEqual([])
})

for (const width of [390, 1440]) {
  test(`生产包演示引导键盘操作与焦点恢复：${width}px`, async ({ page }) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize({ width, height: 900 })
    await stubContract(page)
    await page.goto('/login')
    await page.getByLabel('登录账号', { exact: true }).fill('fe07-route')
    await page.getByLabel('登录口令', { exact: true }).fill('fe07-contract-only')
    await page.getByRole('button', { name: '登录', exact: true }).click()

    const trigger = page.getByRole('button', { name: /演示引导$/ })
    const drawer = page.getByRole('dialog', { name: '3～5 分钟主演示路径' })
    await expect(trigger).toBeVisible()
    await trigger.focus({ timeout: 5000 })
    await page.keyboard.press('Enter')
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText(/Agent 不可用时只展示上传确认/)).toBeVisible()
    const stepLinks = await drawer.locator('ol li a').evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    )
    expect(stepLinks).toEqual(['/reports', '/medications/instructions', '/metrics/entry', '/weekly'])
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.ant-drawer')))).toBe(true)
    }
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(trigger).toBeFocused()

    await page.keyboard.press('Enter')
    const firstStep = drawer.getByRole('link', { name: /前往此步/ }).first()
    await expect(firstStep).toBeVisible()
    await firstStep.focus({ timeout: 5000 })
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/reports')
    await expect(drawer).toBeHidden()
    expect(failures).toEqual([])
  })
}
