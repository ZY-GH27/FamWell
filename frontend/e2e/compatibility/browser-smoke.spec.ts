import { expect, test } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'

const cases = [
  ['/', '让每一份健康记录，都接续到下一步照护'],
  ['/reports', '体检报告'],
  ['/medications', '药品与医嘱清单'],
  ['/metrics/trends', '趋势不止一条线，也有依据'],
  ['/weekly', '健康周报'],
  ['/agent', 'Agent 助手'],
  ['/tech-view', '多智能体技术视图'],
] as const

for (const [path, heading] of cases) {
  test(`深层路由、刷新、控制台与资源：${path}`, async ({ page }) => {
    const failures = collectRuntimeFailures(page)
    await page.goto(path)
    await expect(page.locator('#main-content').getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.reload()
    await expect(page.locator('#main-content').getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '演示引导' })).toBeVisible()
    expect(failures).toEqual([])
  })
}

test('演示引导只跳转现有页面并明确模拟边界', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '演示引导' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('仅使用合成或严格脱敏演示数据', { exact: true })).toBeVisible()
  await expect(page.getByText(/Agent 不可用时只展示上传确认/)).toBeVisible()
  await page.getByRole('link', { name: '前往此步' }).first().click()
  await expect(page).toHaveURL(/\/reports$/)
  await expect(page.locator('#main-content').getByRole('heading', { name: '体检报告', exact: true })).toBeVisible()
})
